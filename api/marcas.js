// Marcas: fabricantes de estufas, calderas y pellet. Cualquiera puede inscribir la suya desde /marcas;
// Óscar la revisa en su panel, la publica y marca hasta cuándo patrocina.
import crypto from 'node:crypto';
import base from './_marcas.json' with { type: 'json' };
import { leer, guardar, borrar, listar, usuarioSesion, estado, json, limpio } from './_lib.js';
import { avisarAdmin } from './_avisos.js';

const TIPOS = ['estufas', 'calderas', 'pellet'];
const MAX_PENDIENTES = 300; // tope por si alguien llena el formulario con un robot
const ruta = id => `marcas/${id}.json`;
const HOY = () => new Date().toISOString().slice(0, 10);
const patrocina = m => m.estado === 'publicada' && !!m.patrocinaHasta && m.patrocinaHasta >= HOY();
const slug = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Lo que ven los técnicos: nunca el CIF, el email ni la persona de contacto
const VISIBLES = ['id', 'marca', 'tipos', 'empresa', 'lugar', 'tel', 'telSat', 'web', 'zona', 'nota', 'enplus', 'humedad', 'ceniza', 'pci'];
const visible = m => ({ ...Object.fromEntries(VISIBLES.map(k => [k, m[k]])), inscrita: true, patrocina: patrocina(m) });

const todas = async () => (await Promise.all((await listar('marcas/')).map(leer))).filter(Boolean);

let cache = { t: 0, lista: [] };
async function publicadas() {
  if (Date.now() - cache.t < 60000) return cache.lista;
  const suyas = (await todas()).filter(m => m.estado === 'publicada').map(visible);
  // Si la marca se inscribe, manda lo que declara; se conserva el dato de placa que ya teníamos
  const lista = suyas.map(m => {
    const b = base.find(x => slug(x.marca) === slug(m.marca));
    return b ? { ...m, placa: b.placa, busca: b.busca } : m;
  });
  const ya = new Set(suyas.map(m => slug(m.marca)));
  lista.push(...base.filter(b => !ya.has(slug(b.marca))));
  lista.sort((a, b) => a.marca.localeCompare(b.marca, 'es'));
  cache = { t: Date.now(), lista };
  return lista;
}

function urlWeb(v) {
  let s = limpio(v, 200);
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null; } catch { return null; }
}

async function inscribir(b, res) {
  if (limpio(b.apellido2)) return json(res, 200, { ok: true }); // campo trampa: solo lo rellenan los robots
  const m = {
    marca: limpio(b.marca, 60), empresa: limpio(b.empresa, 100), cif: limpio(b.cif, 20), contacto: limpio(b.contacto, 80),
    email: limpio(b.email, 120).toLowerCase(), telContacto: limpio(b.telContacto, 30),
    tipos: TIPOS.filter(t => Array.isArray(b.tipos) && b.tipos.includes(t)),
    lugar: limpio(b.lugar, 80), web: urlWeb(b.web), tel: limpio(b.tel, 30), telSat: limpio(b.telSat, 30),
    zona: limpio(b.zona, 120), nota: limpio(b.nota, 400), patrocinio: !!b.patrocinio,
  };
  if (m.tipos.includes('pellet')) Object.assign(m, { enplus: limpio(b.enplus, 40), humedad: limpio(b.humedad, 30), ceniza: limpio(b.ceniza, 30), pci: limpio(b.pci, 30) });
  if (!m.tipos.length) return json(res, 400, { error: 'Marca al menos una opción: estufas, calderas o pellet' });
  if (!slug(m.marca) || !m.empresa || !m.contacto || !m.telContacto) return json(res, 400, { error: 'Rellena la marca, la empresa, la persona de contacto y su teléfono' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.email)) return json(res, 400, { error: 'Email no válido' });
  if (m.web === null) return json(res, 400, { error: 'La dirección web no es válida' });
  if (!b.acepto) return json(res, 400, { error: 'Debes aceptar las condiciones y la política de privacidad' });
  const id = crypto.createHash('sha256').update(slug(m.marca) + '|' + m.email).digest('hex').slice(0, 24);
  const existentes = await todas();
  if (existentes.some(x => x.id === id)) return json(res, 409, { error: 'Ya tenemos la inscripción de esta marca con ese email. Si quieres cambiar algo, escríbenos por WhatsApp.' });
  if (existentes.filter(x => x.estado === 'pendiente').length >= MAX_PENDIENTES) return json(res, 503, { error: 'Ahora mismo no podemos recibir más inscripciones. Escríbenos por WhatsApp.' });
  await guardar(ruta(id), { id, ...m, estado: 'pendiente', fecha: new Date().toISOString(), patrocinaHasta: null });
  await avisarAdmin({ titulo: m.patrocinio ? 'Una marca quiere patrocinar' : 'Nueva marca inscrita', texto: [m.marca, m.empresa, m.tipos.join(', ')].filter(Boolean).join(' · '), url: '/#panel' });
  return json(res, 200, { ok: true });
}

export default async function handler(req, res) {
  try {
    const b = req.body || {};
    if (req.method === 'POST' && b.accion === 'inscribir') return await inscribir(b, res);

    const u = await usuarioSesion(req);
    if (!u) return json(res, 401, { error: 'Entra con tu cuenta' });

    if (req.method === 'GET') {
      if (req.query.todos) {
        if (!u.admin) return json(res, 403, { error: 'Solo el administrador' });
        const marcas = (await todas()).map(m => ({ ...m, patrocina: patrocina(m) }));
        marcas.sort((a, c) => (a.estado === 'pendiente' ? 0 : 1) - (c.estado === 'pendiente' ? 0 : 1) || c.fecha.localeCompare(a.fecha));
        return json(res, 200, { marcas });
      }
      if (!estado(u).acceso) return json(res, 402, { error: 'Acceso no activo' });
      return json(res, 200, { marcas: await publicadas() });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    if (!u.admin) return json(res, 403, { error: 'Solo el administrador' });

    const id = limpio(b.id, 40);
    const m = /^[a-f0-9]{24}$/.test(id) ? await leer(ruta(id)) : null;
    if (!m) return json(res, 404, { error: 'Marca no encontrada' });
    switch (b.accion) {
      case 'publicar': m.estado = 'publicada'; break;
      case 'ocultar': m.estado = 'oculta'; break;
      case 'patrocinio': {
        const f = limpio(b.hasta, 10);
        if (f && (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f)))) return json(res, 400, { error: 'Fecha no válida' });
        if (f && m.estado !== 'publicada') return json(res, 400, { error: 'Publica antes la marca' });
        m.patrocinaHasta = f || null;
        break;
      }
      case 'borrar':
        await borrar(ruta(id)); cache.t = 0;
        return json(res, 200, { ok: true });
      default: return json(res, 400, { error: 'Acción desconocida' });
    }
    await guardar(ruta(id), m);
    cache.t = 0;
    return json(res, 200, { marca: { ...m, patrocina: patrocina(m) } });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Error del servidor. Inténtalo de nuevo.' });
  }
}
