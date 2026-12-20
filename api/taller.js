// Mi taller: agenda privada de cada técnico (clientes, máquinas y visitas).
// Solo la lee y escribe su dueño: no hay ninguna ruta de admin que la abra.
// RGPD: el técnico es el responsable de esos datos y SAT BIOMASA el encargado (art. 28).
// Se guarda cifrado (AES-256-GCM) con una clave propia de cada técnico.
import crypto from 'node:crypto';
import { get, put } from '@vercel/blob';
import { usuarioSesion, estado, json, limpio } from './_lib.js';

const CAMPOS = {
  cliente: ['nombre', 'telefono', 'email', 'direccion', 'localidad', 'provincia', 'notas', 'informado', 'informadoFecha'],
  maquina: ['cid', 'tipo', 'marca', 'modelo', 'serie', 'instalada', 'horas', 'proxima', 'notas'],
  visita: ['cid', 'mid', 'fecha', 'hora', 'tipo', 'hecha', 'importe', 'piezas', 'notas'],
};
const MAX_ITEMS = 5000;

const clave = uid => crypto.createHmac('sha256', process.env.SESSION_SECRET).update('taller:' + uid).digest();
const ruta = uid => `taller/${uid}.bin`;

async function cargar(uid) {
  const r = await get(ruta(uid), { access: 'private', useCache: false }).catch(() => null);
  if (!r || !r.stream) return {};
  const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
  const d = crypto.createDecipheriv('aes-256-gcm', clave(uid), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8')).items || {};
}
async function guardarTodo(uid, items) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave(uid), iv);
  const enc = Buffer.concat([c.update(JSON.stringify({ items }), 'utf8'), c.final()]);
  await put(ruta(uid), Buffer.concat([iv, c.getAuthTag(), enc]), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/octet-stream' });
}

function limpiar(k, src) {
  const o = { k };
  for (const f of CAMPOS[k]) {
    const v = src[f];
    if (f === 'informado' || f === 'hecha') o[f] = !!v;
    else o[f] = limpio(v, f === 'notas' || f === 'piezas' ? 1000 : 160);
  }
  return o;
}

const csvCel = v => { const s = String(v ?? ''); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

export default async function handler(req, res) {
  try {
    const u = await usuarioSesion(req);
    if (!u) return json(res, 401, { error: 'Entra con tu cuenta' });
    if (u.tipo === 'particular') return json(res, 403, { error: 'Mi taller es solo para servicios técnicos' });
    if (u.bloqueado) return json(res, 403, { error: 'Cuenta desactivada' });
    const items = await cargar(u.id);

    if (req.method === 'GET') {
      if (req.query.csv) {
        const cl = Object.entries(items).filter(([, x]) => x.k === 'cliente');
        const filas = [['Cliente', 'Teléfono', 'Email', 'Dirección', 'Localidad', 'Provincia', 'Informado RGPD', 'Máquina', 'Nº serie', 'Próxima revisión', 'Última visita', 'Notas']];
        for (const [cid, c] of cl) {
          const ms = Object.values(items).filter(x => x.k === 'maquina' && x.cid === cid);
          const vs = Object.values(items).filter(x => x.k === 'visita' && x.cid === cid).map(v => v.fecha).sort();
          const base = [c.nombre, c.telefono, c.email, c.direccion, c.localidad, c.provincia, c.informado ? 'Sí ' + (c.informadoFecha || '') : 'No'];
          if (!ms.length) filas.push([...base, '', '', '', vs.at(-1) || '', c.notas]);
          for (const m of ms) filas.push([...base, [m.tipo, m.marca, m.modelo].filter(Boolean).join(' '), m.serie, m.proxima, vs.at(-1) || '', c.notas]);
        }
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="mi-taller.csv"');
        res.setHeader('Cache-Control', 'no-store');
        return res.end('\ufeff' + filas.map(f => f.map(csvCel).join(';')).join('\r\n'));
      }
      return json(res, 200, { items, escribir: estado(u).acceso });
    }

    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    if (!estado(u).acceso) return json(res, 402, { error: 'Tu acceso no está activo: puedes ver y exportar tus datos, pero no cambiarlos.' });
    const b = req.body || {};

    if (b.accion === 'guardar') {
      const it = b.item || {};
      if (!CAMPOS[it.k]) return json(res, 400, { error: 'Tipo no válido' });
      const id = limpio(b.id, 40) || crypto.randomBytes(9).toString('base64url');
      if (!items[id] && Object.keys(items).length >= MAX_ITEMS) return json(res, 400, { error: 'Has llegado al máximo de registros' });
      if (items[id] && items[id].k !== it.k) return json(res, 400, { error: 'Tipo no coincide' });
      const o = limpiar(it.k, it);
      if (it.k === 'cliente' && !o.nombre) return json(res, 400, { error: 'Pon al menos el nombre' });
      if (it.k !== 'cliente' && items[o.cid]?.k !== 'cliente') return json(res, 400, { error: 'Cliente no encontrado' });
      o.creado = items[id]?.creado || Date.now(); o.editado = Date.now();
      items[id] = o;
      // Mantenimiento hecho: la próxima revisión de esa máquina pasa a un año después
      if (o.k === 'visita' && o.hecha && o.fecha && items[o.mid]?.k === 'maquina' && /manten|limpieza|revisi/i.test(o.tipo)) {
        const d = new Date(o.fecha); d.setFullYear(d.getFullYear() + 1);
        const prox = d.toISOString().slice(0, 10);
        if (!items[o.mid].proxima || items[o.mid].proxima < prox) items[o.mid].proxima = prox;
      }
      await guardarTodo(u.id, items);
      return json(res, 200, { id, items });
    }

    if (b.accion === 'borrar') {
      const id = limpio(b.id, 40);
      if (!items[id]) return json(res, 404, { error: 'No encontrado' });
      const k = items[id].k;
      delete items[id];
      for (const [x, v] of Object.entries(items)) {
        if (k === 'cliente' && v.cid === id) delete items[x];
        else if (k === 'maquina' && v.k === 'visita' && v.mid === id) v.mid = '';
      }
      await guardarTodo(u.id, items);
      return json(res, 200, { items });
    }

    // Importación en bloque (traer datos de otra agenda): { accion:'importar', items:{id:{k,...}} }
    if (b.accion === 'importar') {
      const nuevos = b.items || {};
      let n = 0;
      for (const [id0, it] of Object.entries(nuevos)) {
        if (!CAMPOS[it?.k]) continue;
        const id = limpio(id0, 40); if (!id) continue;
        const o = limpiar(it.k, it); o.creado = Number(it.creado) || Date.now(); o.editado = Date.now();
        items[id] = o; n++;
      }
      if (Object.keys(items).length > MAX_ITEMS) return json(res, 400, { error: 'Demasiados registros' });
      await guardarTodo(u.id, items);
      return json(res, 200, { importados: n });
    }

    return json(res, 400, { error: 'Acción no válida' });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Error del servidor' });
  }
}
