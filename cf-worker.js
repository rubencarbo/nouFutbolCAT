/**
 * Cloudflare Worker — nouFutbolCAT: proxy para la API de www.fcf.cat.
 *
 * Por qué existe: la API interna de la FCF (www.fcf.cat/api/competition/...)
 * no tiene CORS habilitado para otros orígenes, así que el navegador no
 * puede llamarla directo desde la app — hace falta un proxy servidor-a-
 * servidor que reenvíe la petición (ahí CORS no aplica) y devuelva la
 * respuesta con cabeceras CORS añadidas. Solo deja pasar peticiones GET a
 * www.fcf.cat (whitelist de origen): no es un proxy abierto.
 *
 * Historial de bloqueos (resumen, no repetir trabajo ya hecho):
 *  1. IP de "proveedor de hosting" (Google Cloud / Deno Deploy) → resuelto
 *     migrando a Cloudflare Workers.
 *  2. 200 OK con "error" colado dentro del JSON bajo carga → vive en
 *     fcfFetch() de app.js (detecta data.error y reintenta), no aquí.
 *  3. 403 por "forma" de la petición (faltaban Sec-Fetch-*, Referer,
 *     cookie de sesión de la propia web) → resuelto imitándolas aquí.
 *  4. Actual: /api/... devuelve 202 Accepted, Content-Type text/html,
 *     CUERPO VACÍO — ni error ni datos. Confirmado que NO es bloqueo de
 *     IP de Cloudflare (la portada carga bien) ni caída general de la FCF
 *     (su propia web funciona perfecto para usuarios reales). Sigue sin
 *     resolver: podría ser un reto JS / huella TLS que ningún cabecero
 *     puede imitar desde un Worker — por eso el modo &debug=1 existe,
 *     para conseguir evidencia en vez de seguir adivinando.
 *
 * Qué cambia en esta versión respecto a la anterior:
 *  - Cabeceras de navegador más completas (sec-ch-ua*) en la llamada real.
 *  - Reintento con criterio correcto: un 2xx con cuerpo VACÍO ahora cuenta
 *    como fallo (antes se reenviaba tal cual al cliente). Presupuesto de
 *    tiempo corto y acotado a propósito (ver MAX_ATTEMPTS/RETRY_DELAY_MS):
 *    app.js ya tiene su PROPIO reintento por encima (fcfFetch(), hasta 3
 *    intentos) con un timeout de 8s por intento — si este Worker tarda
 *    demasiado, el cliente aborta y los dos reintentos se multiplican
 *    entre sí en vez de sumar. Mejor pocos reintentos rápidos aquí.
 *  - La cookie de sesión se cosecha UNA vez por petición entrante (no una
 *    vez por intento): si no ayuda, al menos no duplicamos peticiones de
 *    más a la portada en cada reintento.
 *  - &debug=1 da un informe por intento (status/bytes/content-type) para
 *    por fin confirmar o descartar la hipótesis del reto JS/WAF.
 *  - Deliberadamente SIN caché: la Cache API de Cloudflare no funciona en
 *    dominios *.workers.dev (como este), así que un `caches.default` aquí
 *    sería un no-op silencioso que aparenta ayudar sin hacerlo. Si algún
 *    día hace falta caché de verdad en este dominio, la vía real es
 *    Workers KV (requiere crear y enlazar un namespace en el dashboard
 *    antes de desplegar) — no está aquí todavía a propósito, para no
 *    fingir una mitigación que no existe.
 *
 * Interfaz sin cambios: ?url=<endpoint>[&debug=1] — app.js no se toca.
 */

const ALLOWED_ORIGIN = "https://www.fcf.cat";

// Presupuesto de tiempo deliberadamente corto: 2 intentos, pausa breve fija
// entre ellos. Caso peor realista ≈ 2 × (tiempo de fetch real, normalmente
// bajo 1s) + 400ms de pausa — muy por debajo de los 8s de FETCH_TIMEOUT_MS
// que ya tiene fcfFetch() en app.js, para no acabar compitiendo con su
// propio reintento por encima.
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 400;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET",
  "Access-Control-Allow-Headers": "Content-Type, Accept"
};

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ACCEPT_LANGUAGE = "ca-ES,ca;q=0.9,es-ES;q=0.8,es;q=0.7,en;q=0.6";
const SEC_CH_UA = {
  "sec-ch-ua": '"Chromium";v="131", "Not_A Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"'
};

// Cabeceras de NAVEGACIÓN: la primera visita a la portada, como quien abre
// la web antes de que su JS pida ningún dato.
const UPSTREAM_HEADERS_PAGE = Object.assign({
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": ACCEPT_LANGUAGE,
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-User": "?1",
  "Upgrade-Insecure-Requests": "1"
}, SEC_CH_UA);

// Cabeceras del XHR real a /api/...: lo que manda la propia web de la FCF
// al pedir sus datos (confirmado con una petición real capturada en el
// Network tab — ver el episodio 3 del historial de arriba).
const UPSTREAM_HEADERS_API = Object.assign({
  "User-Agent": UA,
  "Accept": "*/*",
  "Accept-Language": ACCEPT_LANGUAGE,
  "Referer": "https://www.fcf.cat/",
  "DNT": "1",
  "Sec-Fetch-Site": "same-origin",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Dest": "empty"
}, SEC_CH_UA);

function json(status, data) {
  return new Response(JSON.stringify(data), {
    status: status,
    headers: Object.assign({ "Content-Type": "application/json" }, CORS_HEADERS)
  });
}

function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

/** Visita la portada UNA vez para recoger las cookies de sesión/protección
 *  que la FCF pueda exigir luego en /api/... — getSetCookie() es el método
 *  real (estándar Fetch moderno, soportado por Workers) para leer TODAS
 *  las cabeceras Set-Cookie por separado; Headers.get() solo devolvería
 *  una aunque el servidor mande varias. Todo el troceado va protegido: si
 *  la FCF manda algo con un formato inesperado, mejor seguir sin esa
 *  cookie que tirar abajo la petición con un valor de cabecera inválido. */
async function fetchSessionCookies(diag) {
  try {
    const resp = await fetch("https://www.fcf.cat/", { headers: UPSTREAM_HEADERS_PAGE });
    var raw = [];
    try {
      raw = (typeof resp.headers.getSetCookie === "function") ? resp.headers.getSetCookie() : [];
    } catch (e2) { raw = []; }
    var pairs = raw
      .map(function (c) { return String(c).split(";")[0].trim(); })
      .filter(function (c) { return /^[A-Za-z0-9_\-]+=[^\s;]*$/.test(c); });
    if (diag) diag.session = { status: resp.status, setCookieHeaders: raw.length, acceptedPairs: pairs };
    return pairs.join("; ");
  } catch (e) {
    if (diag) diag.session = { error: String((e && e.message) || e) };
    return "";
  }
}

/** Pide target hasta MAX_ATTEMPTS veces, reutilizando la misma cookie de
 *  sesión en todos los intentos (se cosechó una sola vez por petición
 *  entrante, no una vez por intento — ver comentario de cabecera). Éxito =
 *  status 2xx Y cuerpo no vacío: un 202 con 0 bytes es exactamente el
 *  síntoma del bloqueo que estamos investigando, NO un éxito disfrazado,
 *  así que no se reenvía al cliente tal cual (lo que hacía la versión
 *  anterior). */
async function fetchApiWithRetries(target, cookie, diag) {
  const headers = Object.assign({}, UPSTREAM_HEADERS_API, {
    Cookie: ["NEXT_LOCALE=ca", cookie].filter(Boolean).join("; ")
  });

  for (var attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const upstream = await fetch(target, { headers: headers });
    const body = await upstream.text();
    const contentType = upstream.headers.get("content-type") || "";

    if (diag) {
      diag.attempts.push({
        attempt: attempt,
        status: upstream.status,
        bytes: body.length,
        contentType: contentType
      });
    }

    if (upstream.ok && body.trim().length > 0) {
      return { ok: true, status: upstream.status, body: body, contentType: contentType };
    }
    if (attempt < MAX_ATTEMPTS) await sleep(RETRY_DELAY_MS);
  }
  return { ok: false, status: 0, body: "", contentType: "" };
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response("", { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET") {
      return json(405, { error: "Método no permitido" });
    }

    const url = new URL(request.url);
    const target = url.searchParams.get("url");
    if (!target) return json(400, { error: "Falta el parámetro 'url'" });

    let parsed;
    try {
      parsed = new URL(target);
    } catch (e) {
      return json(400, { error: "URL inválida" });
    }
    if (parsed.origin !== ALLOWED_ORIGIN) {
      return json(403, { error: "Este proxy solo reenvía peticiones a " + ALLOWED_ORIGIN });
    }

    const debugMode = url.searchParams.get("debug") === "1";
    const diag = debugMode ? { attempts: [] } : null;

    try {
      const cookie = await fetchSessionCookies(diag);
      const result = await fetchApiWithRetries(parsed.toString(), cookie, diag);

      if (debugMode) {
        diag.ok = result.ok;
        diag.finalStatus = result.status;
        diag.finalBytes = result.body.length;
        if (!result.ok) {
          diag.advice = "Todos los intentos devolvieron un cuerpo vacío o fallaron. Si el status final es 202/403 y el cuerpo es 0 bytes de forma consistente, probablemente sea un reto JS o huella TLS que ningún cabecero puede imitar desde un Worker — habría que valorar un proxy con navegador headless real (Playwright en Cloud Run) en vez de seguir afinando cabeceras aquí.";
        }
        return json(200, diag);
      }

      if (!result.ok) {
        return json(502, {
          error: "upstream_failed",
          hint: "La FCF devolvió un cuerpo vacío o un error en " + MAX_ATTEMPTS + " intento(s). Prueba con &debug=1 para ver el detalle de cada intento."
        });
      }

      // Nunca reenviar el content-type de la FCF tal cual: si viniera con un
      // valor inesperado podría romper la respuesta en el navegador del
      // cliente. Solo se deja pasar si es JSON o texto "normal".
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
