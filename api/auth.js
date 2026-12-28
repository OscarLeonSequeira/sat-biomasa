// Registro, entrada, salida y datos del usuario actual.
import {
  guardar, idDe, buscarPorEmail, emailOcupado, rutaUser, hashPass, passOk, publico,
  cookieSesion, cookieFuera, usuarioSesion, conJefe, json, limpio, PROVINCIAS,
} from './_lib.js';
import { avisarAdmin } from './_avisos.js';

export default async function handler(req, res) {
  try {
    const a = req.query.a;
    if (req.method === 'GET') {
      const u = await usuarioSesion(req);
      return json(res, 200, { user: u ? publico(u) : null });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    const b = req.body || {};

    if (a === 'logout') return json(res, 200, { ok: true }, { 'Set-Cookie': cookieFuera });

    if (a === 'login') {
      const email = limpio(b.email).toLowerCase();
      const u = email && await buscarPorEmail(email);
      if (!u || !passOk(u, String(b.pass || ''))) return json(res, 401, { error: 'Email o contraseña incorrectos' });
      u.ultimoAcceso = new Date().toISOString();
      await guardar(rutaUser(u.id), u);
      await conJefe(u);
      return json(res, 200, { user: publico(u) }, { 'Set-Cookie': cookieSesion(u.id) });
    }

    if (a === 'register') {
      const email = limpio(b.email).toLowerCase();
      const pass = String(b.pass || '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { error: 'Email no válido' });
      if (pass.length < 8) return json(res, 400, { error: 'La contraseña debe tener al menos 8 caracteres' });
      const esAdmin = !!process.env.ADMIN_CODE && limpio(b.codigo) === process.env.ADMIN_CODE;
      const tipo = !esAdmin && b.tipo === 'particular' ? 'particular' : 'tecnico';
      const campos = tipo === 'particular' ? ['nombre', 'tel', 'provincia'] : ['nombre', 'empresa', 'cif', 'registro', 'tel', 'provincia'];
      const datos = Object.fromEntries(campos.map(k => [k, limpio(b[k])]));
      if (tipo === 'particular') {
        if (!datos.nombre || !PROVINCIAS.includes(datos.provincia))
          return json(res, 400, { error: 'Rellena tu nombre y elige tu provincia' });
      } else if (!esAdmin && (!datos.nombre || !datos.empresa || !datos.cif || !datos.registro || !datos.tel))
        return json(res, 400, { error: 'Rellena nombre, empresa, CIF/NIF, nº de registro o carné RITE y teléfono' });
      if (!b.acepto) return json(res, 400, { error: 'Debes aceptar las condiciones y la política de privacidad' });
      const id = idDe(email);
      if (await emailOcupado(email)) return json(res, 409, { error: 'Ya hay una cuenta con ese email. Entra con tu contraseña.' });
      const ahora = new Date().toISOString();
      const u = {
        id, email, tipo, ...datos, ...hashPass(pass), creado: ahora, ultimoAcceso: ahora,
        admin: esAdmin, verificado: esAdmin ? ahora : null, pagadoHasta: null, historial: [],
      };
      if (tipo === 'tecnico') u.publico = { visible: true, zonas: PROVINCIAS.includes(datos.provincia) ? [datos.provincia] : [], tel: datos.tel, web: '', nota: '' };
      await guardar(rutaUser(id), u);
      if (!esAdmin) await avisarAdmin(tipo === 'particular'
        ? { titulo: 'Nuevo particular', texto: [u.nombre, u.provincia].join(' · '), url: '/#panel' }
        : { titulo: 'Nuevo servicio técnico por verificar', texto: [u.empresa, u.nombre, u.provincia].filter(Boolean).join(' · '), url: '/#panel' });
      return json(res, 200, { user: publico(u) }, { 'Set-Cookie': cookieSesion(id) });
    }

    if (a === 'perfil') { // ficha pública del técnico en la Red SAT
      const u = await usuarioSesion(req);
      if (!u) return json(res, 401, { error: 'Sesión caducada' });
      if (u.tipo !== 'tecnico') return json(res, 403, { error: 'Solo para servicios técnicos' });
      const zonas = (Array.isArray(b.zonas) ? b.zonas : []).filter(z => PROVINCIAS.includes(z)).slice(0, 52);
      u.publico = { visible: !!b.visible, zonas, tel: limpio(b.tel, 30), web: limpio(b.web, 120), nota: limpio(b.nota, 300) };
      await guardar(rutaUser(u.id), u);
      return json(res, 200, { user: publico(u) });
    }

    if (a === 'password') {
      const u = await usuarioSesion(req);
      if (!u) return json(res, 401, { error: 'Sesión caducada' });
      if (!passOk(u, String(b.actual || ''))) return json(res, 400, { error: 'La contraseña actual no es correcta' });
      if (String(b.nueva || '').length < 8) return json(res, 400, { error: 'La nueva contraseña debe tener al menos 8 caracteres' });
      Object.assign(u, hashPass(String(b.nueva)));
      await guardar(rutaUser(u.id), u);
      return json(res, 200, { ok: true });
    }

    return json(res, 400, { error: 'Acción desconocida' });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Error del servidor. Inténtalo de nuevo.' });
  }
}
