// Base técnica: solo para técnicos verificados con prueba o cuota en vigor (y el admin).
import docs from './_docs.json' with { type: 'json' };
import { usuarioSesion, estado, json } from './_lib.js';

export default async function handler(req, res) {
  try {
    const u = await usuarioSesion(req);
    if (!u) return json(res, 401, { error: 'Entra con tu cuenta' });
    const e = estado(u);
    if (!e.acceso) return json(res, 402, { error: 'Acceso no activo', estado: e.estado });
    return json(res, 200, docs);
  } catch (err) {
    console.error(err);
    return json(res, 500, { error: 'Error del servidor' });
  }
}
