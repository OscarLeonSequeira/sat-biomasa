// Enlace público de un técnico (/cita/<token>): un particular pide mantenimiento sin crear cuenta.
import { leer, rutaUser, estado, json, limpio, PROVINCIAS } from './_lib.js';
import { MOTIVOS, cabe, crear } from './_solicitudes.js';
import { avisar } from './_avisos.js';

async function tecnicoDe(t) {
  if (!/^[\w-]{8,24}$/.test(t)) return null;
  const c = await leer(`citas/${t}.json`);
  const u = c && await leer(rutaUser(c.uid));
  return u && u.cita === t && estado(u).acceso ? u : null;
}

export default async function handler(req, res) {
  try {
    const b = req.body || {};
    const u = await tecnicoDe(limpio(req.method === 'GET' ? req.query.t : b.t, 40));
    if (!u) return json(res, 404, { error: 'Este enlace ya no está activo. Pide uno nuevo a tu servicio técnico.' });
    const empresa = u.empresa || u.nombre;
    if (req.method === 'GET') return json(res, 200, { empresa, tel: u.publico?.tel || u.tel || '', provincia: u.provincia || '', provincias: PROVINCIAS, motivos: MOTIVOS });
    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    if (b.web) return json(res, 200, { ok: true, empresa }); // casilla trampa: solo la rellenan los robots

    const s = {
      nombre: limpio(b.nombre, 80), telefono: limpio(b.telefono, 20), direccion: limpio(b.direccion), localidad: limpio(b.localidad, 80),
      provincia: PROVINCIAS.includes(b.provincia) ? b.provincia : '', marca: limpio(b.marca, 60), modelo: limpio(b.modelo, 60),
      motivo: MOTIVOS.includes(b.motivo) ? b.motivo : MOTIVOS[0], fecha: /^\d{4}-\d{2}-\d{2}$/.test(b.fecha) ? b.fecha : '',
      fecha2: /^\d{4}-\d{2}-\d{2}$/.test(b.fecha2) ? b.fecha2 : '',
      franja: ['Mañana', 'Tarde'].includes(b.franja) ? b.franja : '', notas: limpio(b.notas, 600), creado: Date.now(),
    };
    if (!s.nombre || !s.localidad) return json(res, 400, { error: 'Escribe tu nombre y tu localidad' });
    if (!/^\d{9,15}$/.test(s.telefono.replace(/[\s.+()-]/g, ''))) return json(res, 400, { error: 'Revisa el teléfono: hacen falta al menos 9 cifras' });
    if (b.acepto !== true) return json(res, 400, { error: 'Marca la casilla de protección de datos para poder enviarla' });
    const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (!await cabe(u.id, ip)) return json(res, 429, { error: 'Ahora mismo no podemos recoger más peticiones por aquí. Llama por teléfono.' });
    await crear(u.id, ip, s);
    await avisar(u.id, { titulo: s.motivo === 'Avería' ? 'Nueva avería' : 'Nueva petición de cita', texto: [s.nombre, s.localidad, [s.marca, s.modelo].filter(Boolean).join(' '), s.motivo].filter(Boolean).join(' · '), url: '/#peticiones' }, !!u.admin);
    return json(res, 200, { ok: true, empresa });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'No se ha podido enviar. Inténtalo de nuevo.' });
  }
}
