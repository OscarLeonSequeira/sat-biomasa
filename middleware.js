// Protección con contraseña de todo el sitio (piloto privado).
// Usuario y contraseña en las variables de entorno SITE_USER y SITE_PASSWORD de Vercel.
export const config = { matcher: '/:path*' };

export default function middleware(request) {
  const user = process.env.SITE_USER || 'sat';
  const pass = process.env.SITE_PASSWORD;
  if (!pass) {
    return new Response('Falta configurar SITE_PASSWORD en Vercel.', { status: 503 });
  }
  const auth = request.headers.get('authorization') || '';
  if (auth.startsWith('Basic ')) {
    try {
      const [u, p] = atob(auth.slice(6)).split(':');
      if (u === user && p === pass) return; // sigue a la página
    } catch (e) {}
  }
  return new Response('Acceso restringido a servicios técnicos.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="SAT BIOMASA", charset="UTF-8"' },
  });
}
