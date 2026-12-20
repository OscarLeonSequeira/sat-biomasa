// Aportes de los técnicos: suben manuales, recetas/códigos o fotos; Óscar los valida y se suman días gratis.
// Regla (Óscar, 20/12): 5 días por manual nuevo, 6 por receta o códigos, 1 por fotos. Máximo 180 días acumulados por aportes.
import crypto from 'node:crypto';
import { put, get, del } from '@vercel/blob';
import { leer, guardar, listar, rutaUser, publico, estado, usuarioSesion, json, limpio } from './_lib.js';

const DIAS = { manual: 5, receta: 6, fotos: 1 };
const MAX_DIAS = 180;
const MAX_BYTES = 3 * 1024 * 1024;
const TIPOS_MIME = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const DIA = 86400000;

// Copia el archivo en el Drive "SAT BIOMASA" (carpeta de su marca) mediante el
// script de Google Apps Script de Óscar. Sin DRIVE_HOOK_URL no hace nada.
async function alDrive(ap) {
  const url = process.env.DRIVE_HOOK_URL, secret = process.env.DRIVE_HOOK_SECRET;
  if (!url || !secret) return null;
  try {
    const r = await get(ap.archivo, { access: 'private', useCache: false });
    if (!r) return null;
    const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
    const ext = (ap.archivo.split('.').pop() || 'pdf');
    const TIP = { manual: 'Manual', receta: 'Receta', fotos: 'Foto' };
    const nombre = ['SATPELLET', ap.marca, ap.modelo || 'General', TIP[ap.tipo] || ap.tipo, ap.id].join('__').replace(/[\\/:*?"<>|]+/g, ' ') + '.' + ext;
    const res = await fetch(url, { method: 'POST', redirect: 'follow', headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ secret, marca: ap.marca, nombre, mime: ap.mime, data: buf.toString('base64') }) });
    const j = await res.json().catch(() => null);
    return j && j.ok ? j.url : null;
  } catch (e) { console.error('drive', e); return null; }
}

export default async function handler(req, res) {
  try {
    const u = await usuarioSesion(req);
    if (!u) return json(res, 401, { error: 'Entra con tu cuenta' });
    if (u.tipo === 'particular' || u.bloqueado) return json(res, 403, { error: 'Solo para servicios técnicos' });

    // Descarga de un archivo (solo admin)
    if (req.method === 'GET' && req.query.archivo) {
      const ap = await leer(`aportes/${limpio(req.query.uid, 40)}/${limpio(req.query.archivo, 40)}.json`);
      if (!ap) return json(res, 404, { error: 'No encontrado' });
      // El admin ve todo; los técnicos con acceso, solo lo publicado en la base
      if (!u.admin && !(ap.publicado && estado(u).acceso)) return json(res, 403, { error: 'No disponible' });
      const r = await get(ap.archivo, { access: 'private' });
      if (!r) return json(res, 404, { error: 'Archivo no encontrado' });
      res.statusCode = 200;
      res.setHeader('Content-Type', ap.mime);
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(ap.nombreArchivo || 'aporte')}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.end(Buffer.from(await new Response(r.stream).arrayBuffer()));
    }

    // Listado: el técnico ve los suyos; el admin, todos
    if (req.method === 'GET') {
      const rutas = (await listar(u.admin && req.query.todos ? 'aportes/' : `aportes/${u.id}/`)).filter(p => p.endsWith('.json'));
      const aportes = (await Promise.all(rutas.map(leer))).filter(Boolean).sort((a, b) => b.fecha.localeCompare(a.fecha));
      const usados = (u.historial || []).filter(h => h.tipo === 'aporte').reduce((s, h) => s + (h.dias || 0), 0);
      return json(res, 200, { aportes, dias: DIAS, maxDias: MAX_DIAS, usados });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    const b = req.body || {};

    // Reenviar al Drive (admin)
    if (b.accion === 'drive') {
      if (!u.admin) return json(res, 403, { error: 'Solo el administrador' });
      const ruta = `aportes/${limpio(b.uid, 40)}/${limpio(b.aid, 40)}.json`;
      const ap = await leer(ruta);
      if (!ap) return json(res, 404, { error: 'Aporte no encontrado' });
      const d = await alDrive(ap);
      if (!d) return json(res, 502, { error: process.env.DRIVE_HOOK_URL ? 'El Drive no respondió. Prueba otra vez.' : 'El Drive aún no está conectado.' });
      ap.driveUrl = d; await guardar(ruta, ap);
      return json(res, 200, { aporte: ap });
    }

    // Publicar o retirar de la base técnica (admin)
    if (b.accion === 'publicar' || b.accion === 'retirar') {
      if (!u.admin) return json(res, 403, { error: 'Solo el administrador' });
      const ruta = `aportes/${limpio(b.uid, 40)}/${limpio(b.aid, 40)}.json`;
      const ap = await leer(ruta);
      if (!ap) return json(res, 404, { error: 'Aporte no encontrado' });
      const rutaDoc = `extra/${ap.id}.json`;
      if (b.accion === 'retirar') { ap.publicado = false; await del(rutaDoc).catch(() => {}); }
      else {
        ap.publicado = true;
        const TIT = { manual: 'Manual', receta: 'Receta / códigos', fotos: 'Fotos' };
        const slug = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        await guardar(rutaDoc, {
          id: 'ap-' + ap.id, fichaId: [slug(ap.marca), slug(ap.modelo)].filter(Boolean).join('--'),
          tipo: ap.tipo === 'manual' ? 'Manual' : ap.tipo === 'receta' ? 'Receta de parámetros' : 'Fotos',
          titulo: `${TIT[ap.tipo]} · ${ap.marca}${ap.modelo ? ' ' + ap.modelo : ''}`,
          texto: (ap.nota ? ap.nota + '\n' : '') + 'Documento subido a SAT BIOMASA' + (ap.nombreArchivo ? ' (' + ap.nombreArchivo + ')' : '') + '.',
          archivoUrl: `/api/aportes?archivo=${ap.id}&uid=${ap.uid}`, fecha: new Date().toISOString(),
        });
      }
      await guardar(ruta, ap);
      return json(res, 200, { aporte: ap });
    }

    // Validar o rechazar (admin)
    if (b.accion === 'validar' || b.accion === 'rechazar') {
      if (!u.admin) return json(res, 403, { error: 'Solo el administrador' });
      const ruta = `aportes/${limpio(b.uid, 40)}/${limpio(b.aid, 40)}.json`;
      const ap = await leer(ruta);
      if (!ap) return json(res, 404, { error: 'Aporte no encontrado' });
      if (ap.estado !== 'pendiente') return json(res, 400, { error: 'Ese aporte ya está revisado' });
      ap.revisado = new Date().toISOString();
      if (b.accion === 'rechazar') {
        ap.estado = 'rechazado'; ap.motivo = limpio(b.motivo, 200); ap.dias = 0;
        await guardar(ruta, ap);
        return json(res, 200, { aporte: ap });
      }
      const t = await leer(rutaUser(ap.uid));
      if (!t) return json(res, 404, { error: 'El técnico ya no existe' });
      const usados = (t.historial || []).filter(h => h.tipo === 'aporte').reduce((s, h) => s + (h.dias || 0), 0);
      const dias = Math.max(0, Math.min(DIAS[ap.tipo] || 0, MAX_DIAS - usados));
      if (dias > 0) {
        if (!t.verificado) t.verificado = ap.revisado;
        const e = estado({ ...t, bloqueado: false });
        const base = Math.max(Date.now(), e.hasta ? new Date(e.hasta).getTime() : 0);
        const despues = new Date(base + dias * DIA).toISOString();
        t.historial = t.historial || [];
        t.historial.push({ fecha: ap.revisado, tipo: 'aporte', importe: 0, forma: 'Aporte', antes: t.pagadoHasta || null, despues, dias });
        t.pagadoHasta = despues;
        await guardar(rutaUser(t.id), t);
      }
      ap.estado = 'validado'; ap.dias = dias;
      const d = await alDrive(ap); if (d) ap.driveUrl = d;
      await guardar(ruta, ap);
      return json(res, 200, { aporte: ap, user: publico(t), tope: dias < (DIAS[ap.tipo] || 0) });
    }

    // Nuevo aporte (técnico)
    const tipo = DIAS[b.tipo] ? b.tipo : null;
    if (!tipo) return json(res, 400, { error: 'Elige el tipo de aporte' });
    const marca = limpio(b.marca, 60), modelo = limpio(b.modelo, 80);
    if (!marca) return json(res, 400, { error: 'Indica la marca' });
    const ext = TIPOS_MIME[b.mime];
    if (!ext) return json(res, 400, { error: 'Sube un PDF o una foto (JPG, PNG o WEBP)' });
    const buf = Buffer.from(String(b.data || ''), 'base64');
    if (u.tipo === 'empleado') return json(res, 403, { error: 'Los aportes los envía el titular de la cuenta' });
    if (!buf.length) return json(res, 400, { error: 'Falta el archivo' });
    if (buf.length > MAX_BYTES) return json(res, 413, { error: 'El archivo pasa de 3 MB. Envíalo por WhatsApp y te lo contamos igual.' });
    const aid = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
    const archivo = `archivos/${u.id}/${aid}.${ext}`;
    await put(archivo, buf, { access: 'private', addRandomSuffix: false, contentType: b.mime });
    const ap = {
      id: aid, uid: u.id, email: u.email, empresa: u.empresa || u.nombre, tipo, marca, modelo,
      nota: limpio(b.nota, 300), archivo, nombreArchivo: limpio(b.nombre, 120), mime: b.mime, size: buf.length,
      fecha: new Date().toISOString(), estado: 'pendiente',
    };
    await guardar(`aportes/${u.id}/${aid}.json`, ap);
    return json(res, 200, { aporte: ap });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Error del servidor' });
  }
}
