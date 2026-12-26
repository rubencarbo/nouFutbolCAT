/**
 * nouFutbolCAT — browser-rendering-worker (opción 3 del proxy FCF, GRATIS)
 *
 * Historial corto: cf-worker.js (cabeceras simuladas desde un Worker normal)
 * dejó de bastar — la FCF empezó a devolver 403 / 202 vacío / 404 vacío de
 * forma cambiante en /api/... Se probó un Chromium real en Google Cloud Run
 * (browser-proxy/) y dio EXACTAMENTE el mismo 202 vacío, aunque el
 * navegador fuera genuino — eso apunta a un bloqueo por categoría de IP
 * ("proveedor de hosting conocido") más que a nada relacionado con
 * cabeceras o huella de navegador: Google Cloud ya estaba bloqueado desde
 * el primer episodio de esta historia (motivo original de migrar a
 * Cloudflare Workers). Cloud Run usa el mismo tipo de rango.
 *
 * La salida: usar un Chromium real, pero alojado en la infraestructura de
 * CLOUDFLARE (no Google Cloud) — su producto "Browser Rendering", incluido
 * gratis en el plan Free de Workers (10 minutos de navegador al día, hasta
 * 3 navegadores a la vez). Mismo mecanismo que browser-proxy/: cargar la
 * portada de fcf.cat de verdad y pedir /api/... DESDE DENTRO de esa página
 * (page.evaluate + fetch), para que Sec-Fetch-*, Referer y cookies salgan
 * genuinamente del navegador — pero esta vez con una IP que no está en
 * ninguna lista de "hosting conocido".
 *
 * Mismo contrato que cf-worker.js / browser-proxy para no tocar app.js:
 *   GET /?url=<endpoint fcf.cat, encodeURIComponent>&key=<PROXY_SECRET>[&debug=1]
 *
 * Despliegue: requiere wrangler (no vale el editor rápido del dashboard,
 * el binding de navegador solo se declara en wrangler.jsonc) — ver
 * README.md de esta carpeta para los pasos completos.
 */

import puppeteer from "@cloudflare/puppeteer";

const ALLOWED_ORIGIN = "https://www.fcf.cat";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const NAV_TIMEOUT_MS = 15000;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET"
};

function json(status, data) {
  return new Response(JSON.stringify(data), {
    status: status,
    headers: Object.assign({ "Content-Type": "application/json" }, CORS_HEADERS)
  });
}

function checkSecret(url, env) {
  if (!env.PROXY_SECRET) return true; // sin secreto configurado = sin comprobación (solo para pruebas)
  return url.searchParams.get("key") === env.PROXY_SECRET;
}

/** Visita la portada de fcf.cat de verdad y pide target DESDE DENTRO de
 *  esa misma página (page.evaluate + fetch) — así Sec-Fetch-*, Referer y
 *  cualquier cookie que la FCF quiera dejar salen genuinamente del propio
 *  Chromium, nada que fingir a mano. Un navegador nuevo por petición: el
 *  plan Free da 10 min/día, de sobra para el volumen de esta app, y así se
 *  evita la complejidad (y el riesgo de fallo, no verificable desde aquí)
 *  de reutilizar sesiones entre invocaciones del Worker. */
async function fetchViaRealBrowser(env, target, diag) {
  const browser = await puppeteer.launch(env.MYBROWSER);
  try {
    const page = await browser.newPage();
    await page.setUserAgent(UA);
    await page.goto("https://www.fcf.cat/", { waitUntil: "load", timeout: NAV_TIMEOUT_MS });

    const result = await page.evaluate(async function (apiUrl) {
      try {
        const res = await fetch(apiUrl, { headers: { Accept: "*/*" } });
        const text = await res.text();
        return { ok: res.ok, status: res.status, contentType: res.headers.get("content-type") || "", body: text };
      } catch (e) {
        return { ok: false, status: 0, contentType: "", body: "", error: String((e && e.message) || e) };
      }
    }, target);

    if (diag) {
      diag.attempts.push({
        status: result.status,
        bytes: (result.body || "").length,
        contentType: result.contentType,
        error: result.error || null,
        bodySnippet: (result.body || "").slice(0, 600)
      });
    }
    return result;
  } finally {
    await browser.close();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (!checkSecret(url, env)) return json(403, { error: "forbidden" });

    const target = url.searchParams.get("url");
    if (!target) return json(400, { error: "Falta el parámetro 'url'" });

    let parsed;
    try { parsed = new URL(target); } catch (e) { return json(400, { error: "URL inválida" }); }
    if (parsed.origin !== ALLOWED_ORIGIN) {
      return json(403, { error: "Este proxy solo reenvía peticiones a " + ALLOWED_ORIGIN });
    }

    const debugMode = url.searchParams.get("debug") === "1";
    const diag = debugMode ? { attempts: [] } : null;

    try {
      const result = await fetchViaRealBrowser(env, parsed.toString(), diag);
      const hasBody = !!(result.body && result.body.trim().length > 0);

      if (debugMode) {
        diag.ok = result.ok && hasBody;
        diag.finalStatus = result.status;
        diag.finalBytes = (result.body || "").length;
        return json(200, diag);
      }

      if (!result.ok || !hasBody) {
        return json(502, {
          error: "upstream_failed",
          hint: "Ni con Browser Rendering (Chromium real en infraestructura de Cloudflare) se consiguió una respuesta con datos. Prueba &debug=1 para ver el detalle."
        });
      }

      const safeType = /^(application\/json|text\/)/i.test(result.contentType) ? result.contentType : "application/json";
      return new Response(result.body, {
        status: result.status,
        headers: Object.assign({ "Content-Type": safeType }, CORS_HEADERS)
      });
    } catch (e) {
      const detail = String((e && e.message) || e);
      if (diag) { diag.caughtError = detail; return json(200, diag); }
      return json(502, { error: "No se pudo contactar con fcf.cat", detail: detail });
    }
  }
};
