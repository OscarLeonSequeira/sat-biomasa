// Activar, desactivar y probar los avisos en este móvil.
import { usuarioSesion, estado, json } from './_lib.js';
import { clavePublica, subValida, subsDe, altaSub, bajaSub, avisar } from './_avisos.js';

export default async function handler(req, res) {
  try {
    const u = await usuarioSesion(req);
    if (!u) return json(res, 401, { error: 'Entra con tu cuenta' });
    if (req.method === 'GET') return json(res, 200, { clave: clavePublica() });
    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    const b = req.body || {}, endpoint = String(b.endpoint || '');
    if (b.accion === 'baja') { await bajaSub(u, endpoint); return json(res, 200, { ok: true }); }
    if (u.tipo !== 'tecnico' && !u.admin) return json(res, 403, { error: 'Solo para servicios técnicos' });
    if (b.accion === 'estado') return json(res, 200, { activo: (await subsDe(u)).some(s => s.endpoint === endpoint) });
    if (!estado(u).acceso) return json(res, 402, { error: 'Tu acceso no está activo' });
    if (b.accion === 'alta') {
      if (!subValida(b.sub)) return json(res, 400, { error: 'Este navegador no admite avisos' });
      await altaSub(u, b.sub);
      const n = await avisar(u.id, { titulo: 'Avisos activados', texto: 'Así te llegarán los avisos de SAT BIOMASA.' }, u.admin);
      return json(res, 200, { ok: true, enviados: n });
    }
    return json(res, 400, { error: 'Acción no válida' });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Error del servidor' });
  }
}
