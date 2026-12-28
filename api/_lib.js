// Utilidades comunes: base de datos (Vercel Blob privado), sesiones y reglas de acceso.
import { put, get, list, del } from '@vercel/blob';
import crypto from 'node:crypto';

export const PRUEBA_DIAS = 15;
export const PRECIOS = { mes: 4.99, anio: 49.9 }; // IVA incluido (anual = 10 meses)
export const PRECIO_EMPLEADO = { mes: 1, anio: 9.9 }; // por cada empleado, IVA incluido
const DIA = 86400000;
export const PROVINCIAS = ['A Coruña','Álava','Albacete','Alicante','Almería','Asturias','Ávila','Badajoz','Baleares','Barcelona','Burgos','Cáceres','Cádiz','Cantabria','Castellón','Ceuta','Ciudad Real','Córdoba','Cuenca','Girona','Granada','Guadalajara','Gipuzkoa','Huelva','Huesca','Jaén','La Rioja','Las Palmas','León','Lleida','Lugo','Madrid','Málaga','Melilla','Murcia','Navarra','Ourense','Palencia','Pontevedra','Salamanca','Santa Cruz de Tenerife','Segovia','Sevilla','Soria','Tarragona','Teruel','Toledo','Valencia','Valladolid','Bizkaia','Zamora','Zaragoza'];

// ---------- Base de datos ----------
export async function leer(path) {
  const r = await get(path, { access: 'private', useCache: false });
  if (!r || !r.stream) return null;
  const txt = await new Response(r.stream).text();
  try { return JSON.parse(txt); } catch { return null; }
}
export async function guardar(path, obj) {
  await put(path, JSON.stringify(obj), {
    access: 'private', addRandomSuffix: false, allowOverwrite: true,
    contentType: 'application/json', cacheControlMaxAge: 60,
  });
}
export async function borrar(path) { await del(path); }
export async function listar(prefix) {
  const out = []; let cursor;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    out.push(...r.blobs.map(b => b.pathname)); cursor = r.hasMore ? r.cursor : null;
  } while (cursor);
  return out;
}

// ---------- Usuarios ----------
export const idDe = email => crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 24);
export const rutaUser = id => `users/${id}.json`;
// El id sale del email del alta y no cambia. Si Óscar corrige el email, correos/<hash del nuevo>.json apunta a la cuenta.
export const rutaCorreo = email => `correos/${idDe(email)}.json`;
export async function buscarPorEmail(email) {
  const u = await leer(rutaUser(idDe(email)));
  if (u && idDe(u.email) === u.id) return u;
  const c = await leer(rutaCorreo(email));
  const v = c && await leer(rutaUser(c.id));
  return v && idDe(v.email) === idDe(email) ? v : null;
}
// Id de la cuenta que ocupa ese email (también si fue su email de alta), o null si está libre
export async function emailOcupado(email) {
  if (await leer(rutaUser(idDe(email)))) return idDe(email);
  return (await buscarPorEmail(email))?.id || null;
}
export function hashPass(pass, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pass, salt, 64).toString('hex') };
}
export function passOk(u, pass) {
  const h = crypto.scryptSync(pass, u.salt, 64);
  const a = Buffer.from(u.hash, 'hex');
  return a.length === h.length && crypto.timingSafeEqual(a, h);
}

// Estado de acceso de un usuario
export function estado(u, ahora = Date.now()) {
  if (u.tipo === 'empleado') { // el acceso del empleado depende de la cuenta de su jefe
    if (u.bloqueado || !u._jefe) return { acceso: false, estado: 'bloqueado' };
    const j = u._jefe;
    return { acceso: j.acceso, estado: j.acceso ? 'empleado' : 'caducado', hasta: j.hasta, dias: j.dias };
  }
  if (u.admin) return { acceso: true, estado: 'admin' };
  if (u.bloqueado) return { acceso: false, estado: 'bloqueado' };
  if (u.tipo === 'particular') return { acceso: false, estado: 'particular' };
  if (u.gratis) return { acceso: true, estado: 'gratis' }; // acceso gratis permanente que da Óscar
  if (!u.verificado) return { acceso: false, estado: 'pendiente' };
  const finPrueba = new Date(u.verificado).getTime() + PRUEBA_DIAS * DIA;
  const pagado = u.pagadoHasta ? new Date(u.pagadoHasta).getTime() : 0;
  const hasta = Math.max(finPrueba, pagado);
  const enPrueba = pagado < finPrueba;
  return {
    acceso: hasta > ahora,
    estado: hasta > ahora ? (enPrueba ? 'prueba' : 'pagando') : 'caducado',
    hasta: new Date(hasta).toISOString(),
    dias: Math.ceil((hasta - ahora) / DIA),
  };
}
export function publico(u) {
  const { hash, salt, ...rest } = u;
  return { ...rest, ...estado(u), ...(u._jefe ? { jefeEmpresa: u._jefe.empresa } : {}) };
}

// ---------- Sesión (cookie firmada) ----------
const SECRET = () => {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error('Falta SESSION_SECRET');
  return s;
};
const firma = v => crypto.createHmac('sha256', SECRET()).update(v).digest('base64url');
export function cookieSesion(id) {
  const exp = Date.now() + 60 * DIA;
  const v = `${id}.${exp}`;
  return `s=${v}.${firma(v)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 86400}`;
}
export const cookieFuera = 's=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
export function idSesion(req) {
  const m = /(?:^|;\s*)s=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  const [id, exp, sig] = m[1].split('.');
  if (!id || !exp || !sig) return null;
  const esperado = firma(`${id}.${exp}`);
  if (sig.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(esperado))) return null;
  if (Number(exp) < Date.now()) return null;
  return id;
}
export async function usuarioSesion(req) {
  const id = idSesion(req);
  if (!id) return null;
  return await conJefe(await leer(rutaUser(id)));
}
// Empleados: añade (sin guardarlo) el estado y la empresa de su jefe
export async function conJefe(u) {
  if (u && u.tipo === 'empleado' && u.jefe) {
    const j = await leer(rutaUser(u.jefe));
    const ok = j && (j.empleados || []).includes(u.id);
    if (ok) Object.defineProperty(u, '_jefe', { enumerable: false, value: { id: j.id, empresa: j.empresa, ...estado(j) } });
  }
  return u;
}

export function json(res, status, obj, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(obj));
}
export const limpio = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
