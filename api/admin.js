// Panel de Óscar: técnicos, verificación y pagos de la cuota (Bizum/transferencia apuntados a mano).
import crypto from 'node:crypto';
import {
  leer, guardar, borrar, listar, rutaUser, hashPass, publico, estado,
  usuarioSesion, json, limpio, PRECIOS, PRECIO_EMPLEADO,
} from './_lib.js';
import { borrarSubs } from './_avisos.js';

const DIA = 86400000;
function sumar(fechaMs, tipo) {
  const d = new Date(fechaMs);
  if (tipo === 'mes') d.setMonth(d.getMonth() + 1);
  else if (tipo === 'anio') d.setFullYear(d.getFullYear() + 1);
  else d.setTime(d.getTime() + 10 * DIA); // regalo de 10 días
  return d.toISOString();
}

export default async function handler(req, res) {
  try {
    const yo = await usuarioSesion(req);
    if (!yo || !yo.admin) return json(res, 403, { error: 'Solo el administrador' });

    if (req.method === 'GET') {
      const rutas = await listar('users/');
      const users = (await Promise.all(rutas.map(leer))).filter(u => u && u.tipo !== 'empleado').map(publico);
      users.sort((a, b) => (b.creado || '').localeCompare(a.creado || ''));
      return json(res, 200, { users, precios: PRECIOS, precioEmpleado: PRECIO_EMPLEADO });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });

    const b = req.body || {};
    const u = await leer(rutaUser(limpio(b.id, 40)));
    if (!u) return json(res, 404, { error: 'Técnico no encontrado' });
    const ahora = new Date().toISOString();
    let extra = {};

    switch (b.accion) {
      case 'verificar': u.verificado = ahora; break; // empieza la prueba de 15 días
      case 'desverificar': u.verificado = null; break;
      case 'gratis': u.gratis = true; if (!u.verificado) u.verificado = ahora; break;
      case 'quitarGratis': u.gratis = false; break;
      case 'bloquear': u.bloqueado = true; break;
      case 'desbloquear': u.bloqueado = false; break;
      case 'pago': case 'regalo': {
        const tipo = b.accion === 'regalo' ? 'regalo' : (b.tipo === 'anio' ? 'anio' : 'mes');
        if (!u.verificado) u.verificado = ahora;
        const e = estado({ ...u, bloqueado: false });
        const base = Math.max(Date.now(), e.hasta ? new Date(e.hasta).getTime() : 0);
        const despues = sumar(base, tipo);
        u.historial = u.historial || [];
        u.historial.push({
          fecha: ahora, tipo, importe: tipo === 'regalo' ? 0 : Math.round((PRECIOS[tipo] + (u.empleados || []).length * PRECIO_EMPLEADO[tipo]) * 100) / 100, empleados: (u.empleados || []).length,
          forma: tipo === 'regalo' ? 'Regalo' : (limpio(b.forma, 20) || 'Bizum'),
          antes: u.pagadoHasta || null, despues,
        });
        u.pagadoHasta = despues;
        break;
      }
      case 'deshacer': {
        const ult = (u.historial || []).pop();
        if (!ult) return json(res, 400, { error: 'No hay nada que deshacer' });
        u.pagadoHasta = ult.antes;
        break;
      }
      case 'password': {
        const nueva = crypto.randomBytes(6).toString('base64url');
        Object.assign(u, hashPass(nueva));
        extra = { nueva };
        break;
      }
      case 'borrar':
        if (u.admin) return json(res, 400, { error: 'No puedes borrar al administrador' });
        await borrar(rutaUser(u.id));
        await borrarSubs(u);
        if (u.cita) await borrar(`citas/${u.cita}.json`);
        return json(res, 200, { ok: true, borrado: u.id });
      default:
        return json(res, 400, { error: 'Acción desconocida' });
    }
    await guardar(rutaUser(u.id), u);
    return json(res, 200, { user: publico(u), ...extra });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Error del servidor' });
  }
}
