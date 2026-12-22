// Peticiones de cita que llegan por el enlace público de cada técnico.
// Se guardan aparte de la agenda (así no se pisan) y cifradas con la misma clave propia del técnico.
import crypto from 'node:crypto';
import { get, put } from '@vercel/blob';
import { listar, borrar } from './_lib.js';
import { cifrar, descifrar } from './_cifrado.js';

export const MOTIVOS = ['Limpieza y mantenimiento', 'Avería', 'Puesta en marcha', 'Otra']; // mismos tipos que las visitas de Mi taller
export const MAX_PENDIENTES = 60;
export const MAX_POR_IP = 5; // al día
const carpeta = uid => `solicitudes/${uid}/`;
const huella = ip => crypto.createHmac('sha256', process.env.SESSION_SECRET).update('ip:' + ip).digest('hex').slice(0, 10);

export async function cabe(uid, ip) {
  const ids = (await listar(carpeta(uid))).map(p => p.slice(carpeta(uid).length));
  const h = huella(ip), ayer = Date.now() - 86400000;
  return ids.length < MAX_PENDIENTES && ids.filter(x => x.split('-')[1] === h && Number(x.split('-')[0]) > ayer).length < MAX_POR_IP;
}
export async function crear(uid, ip, s) {
  const id = `${Date.now()}-${huella(ip)}-${crypto.randomBytes(4).toString('hex')}`;
  await put(carpeta(uid) + id + '.bin', cifrar(uid, Buffer.from(JSON.stringify(s), 'utf8')), { access: 'private', addRandomSuffix: false, contentType: 'application/octet-stream' });
}
async function abrir(uid, path) {
  const r = await get(path, { access: 'private', useCache: false }).catch(() => null);
  if (!r || !r.stream) return null;
  try { return JSON.parse(descifrar(uid, Buffer.from(await new Response(r.stream).arrayBuffer())).toString('utf8')); } catch { return null; }
}
const idOk = id => /^\d+-[0-9a-f]{10}-[0-9a-f]{8}$/.test(id);
export const una = async (uid, id) => idOk(id) ? abrir(uid, carpeta(uid) + id + '.bin') : null;
// Guarda en la petición el día y la hora que el técnico le ha propuesto al cliente
export const cambiar = (uid, id, s) => put(carpeta(uid) + id + '.bin', cifrar(uid, Buffer.from(JSON.stringify(s), 'utf8')), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/octet-stream' });
export const quitar = async (uid, id) => { if (idOk(id)) await borrar(carpeta(uid) + id + '.bin'); };
export async function todas(uid) {
  const l = await Promise.all((await listar(carpeta(uid))).map(async p => {
    const s = await abrir(uid, p); return s && { id: p.slice(carpeta(uid).length, -4), ...s };
  }));
  return l.filter(Boolean).sort((a, b) => a.creado - b.creado);
}
