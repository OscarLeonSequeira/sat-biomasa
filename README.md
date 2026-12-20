# SAT BIOMASA

Base técnica para servicios técnicos de biomasa, con registro propio, verificación manual y cuota (Bizum apuntado a mano).

## Cómo funciona
- `index.html`: entrada/registro, buscador y panel de administración.
- `api/auth.js`: registro, entrada, salida y cambio de contraseña.
- `api/docs.js`: entrega la base técnica (`api/_docs.json`) solo a técnicos con prueba o cuota en vigor.
- `api/admin.js`: panel de Óscar (verificar, +1 mes, +1 año, regalar 10 días, deshacer, nueva contraseña, bloquear, borrar).
- Base de datos: Vercel Blob privado `sat-biomasa-datos` (París), un JSON por usuario en `users/<id>.json`.

## Reglas de acceso
Prueba de 10 días desde la verificación. Cuota 6,05 €/mes o 60,50 €/año (IVA incluido). Al caducar se bloquea el buscador.

## Variables de entorno en Vercel
`BLOB_READ_WRITE_TOKEN` (la crea Vercel al conectar el Blob), `SESSION_SECRET`, `ADMIN_CODE` (para crear la cuenta de administrador en `/#admin`).

## Dominio
Subdominio `app.nuevasenergias.es` → registro CNAME a `cname.vercel-dns.com`.
