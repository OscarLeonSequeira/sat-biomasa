// Avisos en el móvil (Web Push). Las claves VAPID salen de SESSION_SECRET: no hay nada más que configurar.
// Uso: await avisarAdmin({ titulo, texto, url }) o await avisar(uid, {...}). Nunca lanzan error.
import crypto from 'node:crypto';
import webpush from 'web-push';
import { leer, guardar, borrar, listar } from './_lib.js';

const MAX_MOVILES = 6;
// Solo los servicios de avisos de los navegadores: el servidor no debe llamar a cualquier dirección
const HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/;

function claves() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error('Falta SESSION_SECRET');
  const priv = crypto.createHmac('sha256', s).update('vapid:1').digest();
  const ec = crypto.createECDH('prime256v1'); ec.setPrivateKey(priv);
  return { publicKey: ec.getPublicKey().toString('base64url'), privateKey: priv.toString('base64url') };
}
export const clavePublica = () => claves().publicKey;
const ruta = (uid, admin) => `push/${admin ? 'admin' : 'u'}/${uid}.json`;

export function subValida(s) {
  try {
    const url = new URL(s.endpoint);
    return url.protocol === 'https:' && !url.port && HOSTS.test(url.hostname) && s.endpoint.length < 1000
      && Buffer.from(s.keys.p256dh, 'base64url').length === 65 && Buffer.from(s.keys.auth, 'base64url').length === 16;
  } catch { return false; }
}
export async function subsDe(u) { return (await leer(ruta(u.id, u.admin)))?.subs || []; }
export async function altaSub(u, s) {
  const subs = (await subsDe(u)).filter(x => x.endpoint !== s.endpoint);
  subs.push({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });
  await guardar(ruta(u.id, u.admin), { subs: subs.slice(-MAX_MOVILES) });
}
export async function bajaSub(u, endpoint) {
  await guardar(ruta(u.id, u.admin), { subs: (await subsDe(u)).filter(x => x.endpoint !== endpoint) });
}
export const borrarSubs = u => borrar(ruta(u.id, u.admin)).catch(() => {});

async function enviar(path, { titulo, texto = '', url = '/' }) {
  const subs = (await leer(path))?.subs || [];
  if (!subs.length) return 0;
  const datos = JSON.stringify({ titulo: String(titulo).slice(0, 100), texto: String(texto).slice(0, 300), url });
  const vapidDetails = { subject: 'https://app.nuevasenergias.es', ...claves() };
  const muertas = new Set(); let n = 0;
  await Promise.all(subs.map(s => webpush.sendNotification(s, datos, { vapidDetails, TTL: 86400, urgency: 'high', timeout: 5000 })
    .then(() => { n++; })
    .catch(e => { if (e.statusCode === 404 || e.statusCode === 410) muertas.add(s.endpoint); else console.error('aviso', e.statusCode || e.message); })));
  if (muertas.size) await guardar(path, { subs: subs.filter(s => !muertas.has(s.endpoint)) });
  return n;
}
export async function avisar(uid, aviso, admin = false) {
  try { return await enviar(ruta(uid, admin), aviso); } catch (e) { console.error('aviso', e); return 0; }
}
export async function avisarAdmin(aviso) {
  try {
    const n = await Promise.all((await listar('push/admin/')).map(p => enviar(p, aviso)));
    return n.reduce((a, b) => a + b, 0);
  } catch (e) { console.error('aviso', e); return 0; }
}
