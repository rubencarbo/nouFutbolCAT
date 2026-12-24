# fcf-browser-proxy

Proxy alternativo para la API de fcf.cat usando un **Chromium real** (Playwright) en vez de cabeceras HTTP simuladas. Ver el comentario de cabecera en `server.js` para el porqué.

Mismo contrato que `cf-worker.js` (el proxy de Cloudflare Workers): `GET /?url=<endpoint>&key=<PROXY_SECRET>[&debug=1]`.

## Desplegar en Cloud Run

Requiere tener `gcloud` instalado y autenticado (`gcloud auth login`) con acceso al proyecto `noufutbolcat`.

```bash
cd browser-proxy

gcloud config set project noufutbolcat

gcloud run deploy fcf-browser-proxy \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --memory 1Gi \
  --cpu 1 \
  --concurrency 1 \
  --min-instances 0 \
  --max-instances 3 \
  --timeout 60 \
  --set-env-vars PROXY_SECRET=Msqv5PBmPZFX7TqZF3WmMSYePY3QjmQA
```

`--source .` hace que Cloud Build construya la imagen a partir del `Dockerfile` de esta carpeta — no hace falta Docker instalado en tu máquina.

Al terminar, `gcloud` imprime la URL del servicio (algo como `https://fcf-browser-proxy-xxxxxxxxxx-ew.a.run.app`). Esa es la URL que hay que usar en `app.js`.

## Notas

- **`PROXY_SECRET`**: la clave de arriba es un ejemplo generado para esta entrega — puedes dejarla o generar la tuya (`openssl rand -base64 24` o similar). No es seguridad real (viaja visible en el `app.js` público), solo una valla contra bots que escaneen URLs de Cloud Run al azar.
- **`--region`**: `europe-west1` (Bélgica) es una opción segura y ampliamente disponible. Si tu proyecto tiene habilitada `europe-southwest1` (Madrid), esa daría algo menos de latencia al estar más cerca de Catalunya.
- **`--min-instances 0`** (por defecto, sin coste cuando nadie usa la app) implica que la primera petición tras un rato de inactividad tarda más (arranque en frío de Chromium, unos pocos segundos) — si eso resulta molesto en la práctica, cambia a `--min-instances 1` (mantiene siempre una instancia caliente, con un pequeño coste continuo).
- **Importante para quien integre esto en `app.js`**: el timeout actual de `fcfFetch()` (`FETCH_TIMEOUT_MS = 8000`) se pensó para peticiones HTTP simples — un Chromium real, sobre todo en frío, puede tardar más. Si este proxy se usa de verdad, conviene darle más margen (15-20s) específicamente cuando el proveedor activo sea este, no el de Cloudflare.
- Probado localmente en un entorno con Playwright/Chromium preinstalado: el servidor arranca, el endpoint `/health` responde, y las comprobaciones de secreto/origen/parámetros funcionan correctamente. La llamada real a fcf.cat no se pudo probar end-to-end desde ese entorno (acceso de red restringido a ese dominio) — queda pendiente de tu primera prueba real tras desplegar.
