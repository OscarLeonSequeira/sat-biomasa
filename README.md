# SAT BIOMASA

Base técnica para servicios técnicos de biomasa, con registro propio, verificación manual y cuota (Bizum apuntado a mano).

## Cómo funciona
- `index.html`: entrada/registro, buscador y panel de administración.
- `api/auth.js`: registro, entrada, salida y cambio de contraseña.
- `api/docs.js`: entrega la base técnica (`api/_docs.json`) solo a técnicos con prueba o cuota en vigor.
- `api/admin.js`: panel de Óscar (editar datos, verificar, +1 mes, +1 año, regalar 10 días, deshacer, nueva contraseña, bloquear, borrar).
- `api/cita.js` y `cita.html`: enlace público de cada técnico (`/cita/<token>`) para pedir cita sin cuenta. La petición espera en Mi taller > Peticiones: el técnico propone día y hora viendo qué visitas tiene cerca, y solo pasa a la agenda cuando confirma que el cliente está de acuerdo.
- `api/_avisos.js` y `api/avisos.js`: avisos en móvil y ordenador (Web Push). `avisarAdmin({titulo,texto,url})` avisa a Óscar. Las claves salen de `SESSION_SECRET`: si se cambia, hay que volver a activar los avisos.
- `marcas.html` (en `/marcas`) y `api/marcas.js`: inscripción pública de marcas de estufas, calderas, pellet, leña y astilla, revisión y patrocinio desde el panel. Solo salen las marcas inscritas y publicadas.
- `tecnicos.html` (en `/tecnicos`): página pública para captar técnicos. Es la única que Google puede indexar (`vercel.json`, `robots.txt`, `sitemap.xml`); el resto lleva `noindex`.
- Base de datos: Vercel Blob privado `sat-biomasa-datos` (París), un JSON por usuario en `users/<id>.json`. El id sale del email del alta y no cambia: si Óscar corrige el email desde el panel, `correos/<hash>.json` lleva del email nuevo a la cuenta.

## Reglas de acceso
Prueba de 15 días desde la verificación. Cuota 4,99 €/mes o 49,90 €/año (IVA incluido). Al caducar se bloquea el buscador.

## Variables de entorno en Vercel
`BLOB_READ_WRITE_TOKEN` (la crea Vercel al conectar el Blob), `SESSION_SECRET`, `ADMIN_CODE` (para crear la cuenta de administrador en `/#admin`).

## Dominio
Subdominio `app.nuevasenergias.es` → registro CNAME a `cname.vercel-dns.com`.
