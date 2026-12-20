// Base técnica: solo para técnicos verificados con prueba o cuota en vigor (y el admin).
import docs from './_docs.json' with { type: 'json' };
import { usuarioSesion, estado, json, listar, leer } from './_lib.js';

// Documentos subidos por técnicos y publicados por el admin (extra/*.json)
let cache = { t: 0, extra: [] };
async function extra() {
  if (Date.now() - cache.t < 60000) return cache.extra;
  const rutas = await listar('extra/');
  cache = { t: Date.now(), extra: (await Promise.all(rutas.map(leer))).filter(Boolean) };
  return cache.extra;
}

export default async function handler(req, res) {
  try {
    const u = await usuarioSesion(req);
    if (!u) return json(res, 401, { error: 'Entra con tu cuenta' });
    const e = estado(u);
    if (!e.acceso) return json(res, 402, { error: 'Acceso no activo', estado: e.estado });
    return json(res, 200, [...(await extra()), ...docs]);
  } catch (err) {
    console.error(err);
    return json(res, 500, { error: 'Error del servidor' });
  }
}
