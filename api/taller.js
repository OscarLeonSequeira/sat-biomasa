// Mi taller: agenda privada de cada técnico (clientes, máquinas y visitas).
// Solo la lee y escribe su dueño: no hay ninguna ruta de admin que la abra.
// RGPD: el técnico es el responsable de esos datos y SAT BIOMASA el encargado (art. 28).
// Se guarda cifrado (AES-256-GCM) con una clave propia de cada técnico.
import crypto from 'node:crypto';
import { get, put } from '@vercel/blob';
import { usuarioSesion, estado, json, limpio, leer, guardar, borrar, idDe, emailOcupado, rutaUser, hashPass } from './_lib.js';
import { cifrar, descifrar } from './_cifrado.js';
import { todas, una, cambiar, quitar } from './_solicitudes.js';

const CAMPOS = {
  cliente: ['nombre', 'telefono', 'email', 'direccion', 'localidad', 'provincia', 'notas', 'informado', 'informadoFecha'],
  maquina: ['cid', 'tipo', 'marca', 'modelo', 'serie', 'instalada', 'horas', 'proxima', 'notas'],
  visita: ['cid', 'mid', 'fecha', 'hora', 'tipo', 'hecha', 'importe', 'piezas', 'notas', 'asignado', 'parte', 'fin'],
};
const MAX_ITEMS = 5000;
const MAX_EMPLEADOS = 20;
const MAX_FOTOS = 4;

const ruta = uid => `taller/${uid}.bin`;

async function cargar(uid) {
  const r = await get(ruta(uid), { access: 'private', useCache: false }).catch(() => null);
  if (!r || !r.stream) return {};
  const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
  return JSON.parse(descifrar(uid, buf).toString('utf8')).items || {};
}
async function guardarTodo(uid, items) {
  await put(ruta(uid), cifrar(uid, Buffer.from(JSON.stringify({ items }), 'utf8')), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/octet-stream' });
}

function limpiar(k, src) {
  const o = { k };
  for (const f of CAMPOS[k]) {
    const v = src[f];
    if (f === 'informado' || f === 'hecha') o[f] = !!v;
    else if (f === 'parte') o[f] = limpiarParte(v);
    else o[f] = limpio(v, f === 'notas' || f === 'piezas' ? 1000 : 160);
  }
  return o;
}

// Parte de trabajo: lo rellena el técnico o su empleado en la visita
function limpiarParte(p) {
  if (!p || typeof p !== 'object') return null;
  const firma = typeof p.firma === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.firma) && p.firma.length < 80000 ? p.firma : '';
  return {
    trabajo: limpio(p.trabajo, 2000), firma, firmante: limpio(p.firmante, 80),
    fotos: (Array.isArray(p.fotos) ? p.fotos : []).map(f => limpio(f, 40)).filter(f => /^[\w-]+$/.test(f)).slice(0, MAX_FOTOS),
    por: limpio(p.por, 80), cerrado: limpio(p.cerrado, 30),
  };
}
const rutaFoto = (dueno, fid) => `taller-fotos/${dueno}/${fid}.bin`;

const csvCel = v => { const s = String(v ?? ''); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

// Mantenimiento hecho: la próxima revisión de esa máquina pasa a un año después
function proxima(items, o) {
  if (o.hecha && o.fecha && items[o.mid]?.k === 'maquina' && /manten|limpieza|revisi/i.test(o.tipo)) {
    const d = new Date(o.fecha); d.setFullYear(d.getFullYear() + 1);
    const prox = d.toISOString().slice(0, 10);
    if (!items[o.mid].proxima || items[o.mid].proxima < prox) items[o.mid].proxima = prox;
  }
}
async function subirFoto(res, dueno, items, vid, data) {
  const v = items[vid];
  if (!v || v.k !== 'visita') return json(res, 404, { error: 'Visita no encontrada' });
  const buf = Buffer.from(String(data || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64');
  if (buf.length < 100 || buf.length > 1.5e6 || buf[0] !== 0xff || buf[1] !== 0xd8) return json(res, 400, { error: 'Foto no válida (JPG de hasta 1,5 MB)' });
  v.parte = v.parte || limpiarParte({});
  if (v.parte.fotos.length >= MAX_FOTOS) return json(res, 400, { error: 'Máximo ' + MAX_FOTOS + ' fotos por visita' });
  const fid = crypto.randomBytes(9).toString('base64url');
  await put(rutaFoto(dueno, fid), cifrar(dueno, buf), { access: 'private', addRandomSuffix: false, contentType: 'application/octet-stream' });
  v.parte.fotos.push(fid);
  await guardarTodo(dueno, items);
  return json(res, 200, { fid, fotos: v.parte.fotos });
}

export default async function handler(req, res) {
  try {
    const u = await usuarioSesion(req);
    if (!u) return json(res, 401, { error: 'Entra con tu cuenta' });
    if (u.tipo === 'particular') return json(res, 403, { error: 'Mi taller es solo para servicios técnicos' });
    if (u.bloqueado) return json(res, 403, { error: 'Cuenta desactivada' });
    const emp = u.tipo === 'empleado';
    if (emp && !estado(u).acceso) return json(res, 402, { error: 'La cuenta de tu empresa no está activa. Avisa a tu responsable.' });
    const dueno = emp ? u._jefe.id : u.id;
    const items = await cargar(dueno);
    const b0 = req.body || {};

    // Fotos de los partes (cifradas igual que la agenda)
    if (req.method === 'GET' && req.query.foto) {
      const fid = limpio(req.query.foto, 40), v = items[limpio(req.query.v, 40)];
      if (!v || v.k !== 'visita' || !(v.parte?.fotos || []).includes(fid) || (emp && v.asignado !== u.id)) return json(res, 404, { error: 'No encontrada' });
      const r = await get(rutaFoto(dueno, fid), { access: 'private', useCache: false }).catch(() => null);
      if (!r || !r.stream) return json(res, 404, { error: 'No encontrada' });
      res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'private, max-age=86400');
      return res.end(descifrar(dueno, Buffer.from(await new Response(r.stream).arrayBuffer())));
    }

    // ---- Empleado: solo ve sus visitas asignadas y rellena el parte ----
    if (emp) {
      const mias = Object.entries(items).filter(([, x]) => x.k === 'visita' && x.asignado === u.id);
      if (req.method === 'GET') {
        const out = {};
        for (const [id, v] of mias) { out[id] = v; if (items[v.cid]) out[v.cid] = items[v.cid]; if (items[v.mid]) out[v.mid] = items[v.mid]; }
        for (const [id, m] of Object.entries(items)) if (m.k === 'maquina' && out[m.cid]) out[id] = m;
        return json(res, 200, { items: out, escribir: true, rol: 'empleado', empresa: u._jefe.empresa });
      }
      const v = items[limpio(b0.id, 40)];
      if (!v || v.k !== 'visita' || v.asignado !== u.id) return json(res, 404, { error: 'Visita no encontrada' });
      if (b0.accion === 'foto') return subirFoto(res, dueno, items, limpio(b0.id, 40), b0.data);
      if (b0.accion !== 'parte') return json(res, 403, { error: 'Solo puedes rellenar el parte de tus visitas' });
      const p = limpiarParte({ ...b0.parte, fotos: v.parte?.fotos || [], por: u.nombre || u.email });
      v.parte = p; v.hecha = !!b0.hecha; v.piezas = limpio(b0.piezas ?? v.piezas, 1000);
      if (v.hecha) { v.fin = new Date().toISOString(); p.cerrado = v.fin; proxima(items, v); }
      v.editado = Date.now();
      await guardarTodo(dueno, items);
      return json(res, 200, { ok: true, visita: v });
    }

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
      const equipo = [];
      for (const eid of u.empleados || []) { const e = await leer(rutaUser(eid)); if (e) equipo.push({ id: e.id, nombre: e.nombre, email: e.email }); }
      return json(res, 200, { items, escribir: estado(u).acceso, equipo, solicitudes: await todas(u.id), cita: u.cita || '' });
    }

    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    if (!estado(u).acceso) return json(res, 402, { error: 'Tu acceso no está activo: puedes ver y exportar tus datos, pero no cambiarlos.' });
    const b = b0;

    // ---- Equipo: alta, baja y nueva contraseña de empleados ----
    if (b.accion === 'empleadoAlta') {
      if (u.tipo !== 'tecnico' && !u.admin) return json(res, 403, { error: 'Solo el titular' });
      const email = limpio(b.email).toLowerCase(), nombre = limpio(b.nombre, 80);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !nombre) return json(res, 400, { error: 'Pon nombre y un email válido' });
      if ((u.empleados || []).length >= MAX_EMPLEADOS) return json(res, 400, { error: 'Máximo ' + MAX_EMPLEADOS + ' empleados' });
      const id = idDe(email);
      if (await emailOcupado(email)) return json(res, 400, { error: 'Ese email ya tiene cuenta en SAT BIOMASA' });
      const pass = crypto.randomBytes(6).toString('base64url');
      const { salt, hash } = hashPass(pass);
      await guardar(rutaUser(id), { id, email, nombre, tipo: 'empleado', jefe: u.id, empresa: u.empresa, salt, hash, creado: new Date().toISOString() });
      u.empleados = [...(u.empleados || []), id];
      await guardar(rutaUser(u.id), u);
      return json(res, 200, { id, pass });
    }
    if (b.accion === 'empleadoBaja' || b.accion === 'empleadoClave') {
      const id = limpio(b.empleado, 40);
      if (!(u.empleados || []).includes(id)) return json(res, 404, { error: 'Empleado no encontrado' });
      const e = await leer(rutaUser(id));
      if (b.accion === 'empleadoClave') {
        if (!e) return json(res, 404, { error: 'Empleado no encontrado' });
        const pass = crypto.randomBytes(6).toString('base64url');
        Object.assign(e, hashPass(pass)); await guardar(rutaUser(id), e);
        return json(res, 200, { pass });
      }
      if (e && e.tipo === 'empleado' && e.jefe === u.id) await borrar(rutaUser(id));
      u.empleados = u.empleados.filter(x => x !== id);
      await guardar(rutaUser(u.id), u);
      for (const v of Object.values(items)) if (v.k === 'visita' && v.asignado === id) v.asignado = '';
      await guardarTodo(u.id, items);
      return json(res, 200, { ok: true });
    }
    // ---- Enlace público de citas y peticiones que llegan por él ----
    if (b.accion === 'enlace') { // con nuevo:true el enlace anterior deja de funcionar
      if (!u.cita || b.nuevo) {
        const viejo = u.cita;
        u.cita = crypto.randomBytes(8).toString('base64url');
        await guardar(`citas/${u.cita}.json`, { uid: u.id });
        await guardar(rutaUser(u.id), u);
        if (viejo) await borrar(`citas/${viejo}.json`);
      }
      return json(res, 200, { cita: u.cita });
    }
    if (b.accion === 'solicitudNo') { await quitar(u.id, limpio(b.id, 60)); return json(res, 200, { ok: true }); }
    if (b.accion === 'solicitudPropuesta') { // aún no toca la agenda: falta que el cliente diga que sí
      const id = limpio(b.id, 60), s = await una(u.id, id);
      if (!s) return json(res, 404, { error: 'Esa petición ya no está' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.fecha)) return json(res, 400, { error: 'Elige el día que le propones' });
      s.propuesta = { fecha: b.fecha, hora: /^\d{2}:\d{2}$/.test(b.hora) ? b.hora : '', asignado: (u.empleados || []).includes(b.asignado) ? b.asignado : '', enviada: Date.now() };
      await cambiar(u.id, id, s);
      return json(res, 200, { propuesta: s.propuesta });
    }
    if (b.accion === 'solicitudOk') {
      const sid = limpio(b.id, 60), s = await una(u.id, sid);
      if (!s) return json(res, 404, { error: 'Esa petición ya no está' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.fecha)) return json(res, 400, { error: 'Elige el día de la visita' });
      if (Object.keys(items).length + 3 > MAX_ITEMS) return json(res, 400, { error: 'Has llegado al máximo de registros' });
      const nuevo = o => { const id = crypto.randomBytes(9).toString('base64url'); items[id] = { ...limpiar(o.k, o), creado: Date.now(), editado: Date.now() }; return id; };
      const t9 = v => String(v || '').replace(/\D/g, '').slice(-9), igual = (a, z) => String(a || '').trim().toLowerCase() === String(z || '').trim().toLowerCase();
      // Si el teléfono ya es de un cliente se usa su ficha, sin cambiarle nada
      let cid = Object.keys(items).find(x => items[x].k === 'cliente' && t9(items[x].telefono) === t9(s.telefono));
      const era = !!cid;
      if (!cid) cid = nuevo({ k: 'cliente', ...s, notas: '', informado: true, informadoFecha: new Date(s.creado).toISOString().slice(0, 10) });
      const suyas = Object.keys(items).filter(x => items[x].k === 'maquina' && items[x].cid === cid);
      let mid = s.marca ? suyas.find(x => igual(items[x].marca, s.marca) && (!s.modelo || igual(items[x].modelo, s.modelo))) : (suyas.length === 1 ? suyas[0] : '');
      if (!mid && s.marca) mid = nuevo({ k: 'maquina', cid, marca: s.marca, modelo: s.modelo });
      const dir = [s.direccion, s.localidad, s.provincia].filter(Boolean).join(', ');
      const notas = [s.notas, era ? `Pedida por el enlace: ${s.nombre}, ${dir}` : 'Pedida por el enlace'].filter(Boolean).join('\n');
      const vid = nuevo({ k: 'visita', cid, mid: mid || '', fecha: b.fecha, hora: /^\d{2}:\d{2}$/.test(b.hora) ? b.hora : '', tipo: s.motivo, notas, asignado: (u.empleados || []).includes(b.asignado) ? b.asignado : '' });
      await guardarTodo(u.id, items);
      await quitar(u.id, sid);
      return json(res, 200, { items, visita: vid });
    }
    if (b.accion === 'foto') return subirFoto(res, u.id, items, limpio(b.id, 40), b.data);
    if (b.accion === 'parte') {
      const v = items[limpio(b.id, 40)];
      if (!v || v.k !== 'visita') return json(res, 404, { error: 'Visita no encontrada' });
      v.parte = limpiarParte({ ...b.parte, fotos: v.parte?.fotos || [], por: u.nombre || u.email });
      v.hecha = !!b.hecha; v.piezas = limpio(b.piezas ?? v.piezas, 1000);
      if (v.hecha) { v.fin = new Date().toISOString(); v.parte.cerrado = v.fin; proxima(items, v); }
      v.editado = Date.now();
      await guardarTodo(u.id, items);
      return json(res, 200, { ok: true, visita: v });
    }

    // Cambiar solo el día y la hora: no toca el parte ni nada que haya guardado el empleado mientras tanto
    if (b.accion === 'mover') {
      const v = items[limpio(b.id, 40)];
      if (!v || v.k !== 'visita') return json(res, 404, { error: 'Visita no encontrada' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.fecha) || isNaN(new Date(b.fecha))) return json(res, 400, { error: 'Elige el día de la visita' });
      const m = items[v.mid], unAno = f => { const o = { h: { k: 'maquina' } }; proxima(o, { ...v, fecha: f, mid: 'h' }); return o.h.proxima; };
      // Si la próxima revisión salió de la fecha antigua, se vuelve a calcular con las visitas hechas de esa máquina
      const recalcular = v.hecha && v.fecha && m?.proxima && m.proxima === unAno(v.fecha);
      v.fecha = b.fecha; v.hora = /^\d{2}:\d{2}$/.test(b.hora) ? b.hora : ''; v.editado = Date.now();
      if (recalcular) { m.proxima = ''; for (const x of Object.values(items)) if (x.k === 'visita' && x.mid === v.mid) proxima(items, x); }
      await guardarTodo(u.id, items);
      return json(res, 200, { ok: true, items });
    }

    if (b.accion === 'guardar') {
      const it = b.item || {};
      if (!CAMPOS[it.k]) return json(res, 400, { error: 'Tipo no válido' });
      const id = limpio(b.id, 40) || crypto.randomBytes(9).toString('base64url');
      if (!items[id] && Object.keys(items).length >= MAX_ITEMS) return json(res, 400, { error: 'Has llegado al máximo de registros' });
      if (items[id] && items[id].k !== it.k) return json(res, 400, { error: 'Tipo no coincide' });
      const o = limpiar(it.k, it);
      if (it.k === 'cliente' && !o.nombre) return json(res, 400, { error: 'Pon al menos el nombre' });
      if (it.k !== 'cliente' && items[o.cid]?.k !== 'cliente') return json(res, 400, { error: 'Cliente no encontrado' });
      const antes = items[id];
      o.creado = antes?.creado || Date.now(); o.editado = Date.now();
      items[id] = o;
      if (o.k === 'visita') {
        if (o.asignado && !(u.empleados || []).includes(o.asignado)) o.asignado = '';
        if (o.parte) o.parte.fotos = antes?.parte?.fotos || []; // las fotos solo se añaden con accion 'foto'
        else if (antes?.parte) o.parte = antes.parte;
        proxima(items, o);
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
