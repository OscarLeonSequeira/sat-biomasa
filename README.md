# SAT BIOMASA · piloto privado

Buscador de solo lectura con las Fichas SAT propias (alarmas, recetas, menús) y los enlaces a la documentación oficial. Todo el sitio pide usuario y contraseña.

## Puesta en marcha en Vercel (una vez)
1. Vercel → Add New → Project → importar `OscarLeonSequeira/sat-biomasa`. Framework: Other. Sin comando de build.
2. Settings → Environment Variables: `SITE_PASSWORD` (obligatoria) y `SITE_USER` (opcional, por defecto `sat`).
3. Deploy. Cada cambio que se suba a `main` se publica solo.

## Datos
`data.json` es una copia de la base de la app (colección `docs`). Se regenera desde la app cuando haya fichas nuevas.
