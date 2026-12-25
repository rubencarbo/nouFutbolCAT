# fcf-browser-rendering-proxy

Tercera versión del proxy de la API de fcf.cat: Chromium real, pero esta vez alojado en la infraestructura de **Cloudflare** (producto "Browser Rendering", incluido gratis en el plan Free de Workers — 10 min/día de navegador, hasta 3 a la vez), no en Google Cloud. Ver el comentario de cabecera de `src/index.js` para el porqué completo.

Mismo contrato que `cf-worker.js` y `browser-proxy/`: `GET /?url=<endpoint>&key=<PROXY_SECRET>[&debug=1]`.

## Por qué este, y no el de Google Cloud Run (`browser-proxy/`)

`browser-proxy/` (Cloud Run) usaba un Chromium real pero seguía dando el mismo 202 vacío que antes — probable bloqueo por categoría de IP de Google Cloud (ya nos pasó con la Cloud Function original, el motivo de migrar a Cloudflare meses atrás). Cloudflare, en cambio, ya ha demostrado no estar en esa lista (la portada siempre ha cargado bien desde ahí). Este Worker usa el mismo mecanismo de "navegador real" pero con una IP de origen que sí nos deja pasar.

## Desplegar (gratis, sin tarjeta de crédito nueva)

El binding de navegador **no se puede añadir desde el editor rápido del dashboard** — solo se declara en `wrangler.jsonc`, así que hace falta la herramienta `wrangler`. La forma más simple sin instalar nada en tu ordenador es **GitHub Codespaces** (un VS Code completo dentro del navegador, gratis, ligado a tu propio repositorio):

1. Ve a tu repositorio en GitHub.
2. Botón verde **"Code"** → pestaña **"Codespaces"** → **"Create codespace on main"**.
3. Espera a que cargue (es un editor con terminal integrada, se abre en el navegador).
4. En la terminal de abajo, pega:
   ```bash
   cd browser-rendering-worker
   npm install
   ```
5. Luego:
   ```bash
   npx wrangler login
   ```
   Se abrirá una pestaña nueva pidiéndote que autorices el acceso a tu cuenta de Cloudflare — acepta, y vuelve a la pestaña del Codespace.
6. Por último:
   ```bash
   npx wrangler deploy
   ```
7. Al terminar, imprime una URL como `https://fcf-browser-rendering-proxy.<tu-subdominio>.workers.dev` — esa es la que hay que probar y luego conectar a la app.

## Notas

- **`PROXY_SECRET`** ya viene puesto en `wrangler.jsonc` (un valor generado para esta entrega) — no hace falta tocarlo, pero puedes cambiarlo si quieres.
- **Límite gratuito**: 10 minutos de navegador al día. Cada petición de esta app usa el navegador solo unos segundos (carga la portada + una llamada), así que para 7-8 usuarios debería sobrar de largo. Si algún día se queda corto, el error sería un 429 ("demasiadas peticiones") hasta el día siguiente (hora UTC).
- Probado en este entorno solo hasta donde se puede sin credenciales de Cloudflare: sintaxis del Worker y de `wrangler.jsonc` verificadas. La llamada real a fcf.cat —y si Browser Rendering de verdad esquiva el bloqueo— solo se puede confirmar tras desplegar y probar con `&debug=1`.
