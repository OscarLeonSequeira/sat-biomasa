// Red SAT: directorio de servicios técnicos de España por provincia.
// Lo ve cualquier usuario con sesión (particulares incluidos). Solo salen técnicos verificados,
// con prueba o cuota en vigor y que tengan su ficha pública visible.
import { leer, listar, usuarioSesion, estado, json, limpio, PROVINCIAS } from './_lib.js';

let cache = { t: 0, lista: [] };

async function tecnicosVisibles() {
  if (Date.now() - cache.t < 120000) return cache.lista;
  const rutas = await listar('users/');
  const users = (await Promise.all(rutas.map(leer))).filter(Boolean);
  const lista = users
    .filter(u => u.tipo !== 'particular' && u.publico?.visible && u.publico.zonas?.length && estado(u).acceso)
    .map(u => ({ empresa: u.empresa, nombre: u.nombre, zonas: u.publico.zonas, tel: u.publico.tel || u.tel, web: u.publico.web, nota: u.publico.nota, base: u.provincia }));
  cache = { t: Date.now(), lista };
  return lista;
}

export default async function handler(req, res) {
  try {
    const u = await usuarioSesion(req);
    if (!u) return json(res, 401, { error: 'Entra con tu cuenta' });
    if (u.bloqueado) return json(res, 403, { error: 'Cuenta desactivada' });
    const prov = limpio(req.query.provincia, 40);
    const lista = await tecnicosVisibles();
    const cuenta = Object.fromEntries(PROVINCIAS.map(p => [p, lista.filter(t => t.zonas.includes(p)).length]));
    if (!prov) return json(res, 200, { provincias: PROVINCIAS, cuenta });
    if (!PROVINCIAS.includes(prov)) return json(res, 400, { error: 'Provincia no válida' });
    const tecnicos = lista.filter(t => t.zonas.includes(prov))
      .sort((a, b) => (b.base === prov) - (a.base === prov) || (a.empresa || '').localeCompare(b.empresa || ''));
    return json(res, 200, { provincia: prov, tecnicos, cuenta });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Error del servidor' });
  }
}
