/**
 * Cloudflare Worker — nouFutbolCAT: proxy para la API pública de fcf.cat.
 *
 * Cloudflare es una red de CDN/edge, no una nube de "máquinas virtuales"
 * como Google Cloud/AWS/Azure/Deno Deploy — también da servicio a millones
 * de webs normales, así que es menos probable que su rango de IP entero
 * esté en una lista de "proveedores de hosting" bloqueados por WAF (el
 * daño colateral de bloquear Cloudflare sería enorme para cualquiera).
 * Confirmado (diciembre 2026): la portada de fcf.cat SÍ carga bien a
 * través de este Worker — el bloqueo NO es por rango de IP de Cloudflare,
 * es específico de las rutas /api/...
 *
 * Solo deja pasar peticiones a www.fcf.cat (whitelist de origen) para que
 * esto no se pueda usar como proxy abierto hacia cualquier URL.
 */

const ALLOWED_ORIGIN = "https://www.fcf.cat";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET",
  "Access-Control-Allow-Headers": "Content-Type, Accept"
};

const COMMON_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept-Language": "ca,es;q=0.9,en;q=0.8"
};

// Confirmado con datos reales (octubre 2026): un 200 con "error" colado
// dentro del JSON (p.ej. "Queue limit reached.") era saturación puntual de
// la FCF — eso vive en fcfFetch() de app.js, no aquí.
//
// Confirmado con datos reales (noviembre-diciembre 2026), episodio nuevo y
// distinto: la FCF empezó a devolver 403 (CloudFront) para /api/... salvo
// que la petición llevara cabeceras de navegador real haciendo una llamada
// "desde dentro" de su propia página (Sec-Fetch-Site: same-origin, etc. —
// ver UPSTREAM_HEADERS). Esas cabeceras arreglaron el 403, pero apareció
// un fallo más fino: 202 Accepted con cuerpo VACÍO y Content-Type text/html
// — ni error ni datos, nada. La portada de fcf.cat (HTML normal, sin
// "/api/") SÍ cargaba bien a través de este mismo Worker, lo que descarta
// un bloqueo de todo el rango de IP de Cloudflare: el bloqueo es solo
// sobre /api/..., y es casi seguro que depende de una cookie de sesión
// que la FCF entrega al cargar la página y exige luego en sus llamadas a
// la API (exactamente lo que hace su propia web sin que el usuario lo
// note: carga la página, y SOLO DESPUÉS pide los datos).
//
// Por eso cada petición a /api/... ahora hace primero un GET de "calentar"
// a la portada (fetchSessionCookies) para recoger esa cookie, y la reusa
// en la petición real. Duplica una petición por llamada (más lento), pero
// no hay otra forma de conseguir esa cookie sin ejecutar JavaScript real.
const UPSTREAM_HEADERS_PAGE = Object.assign({}, COMMON_HEADERS, {
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-User": "?1",
  "Upgrade-Insecure-Requests": "1"
});

const UPSTREAM_HEADERS_API = Object.assign({}, COMMON_HEADERS, {
  Accept: "*/*",
  Referer: "https://www.fcf.cat/",
  DNT: "1",
  "Sec-Fetch-Site": "same-origin",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Dest": "empty"
});

function json(status, data) {
  return new Response(JSON.stringify(data), {
    status: status,
    headers: Object.assign({ "Content-Type": "application/json" }, CORS_HEADERS)
  });
}

/** Visita la portada de fcf.cat para recoger las cookies de sesión/protección
 *  que luego exige en /api/... — getSetCookie() es el método real (parte
 *  del estándar Fetch moderno, soportado por Cloudflare Workers) para leer
 *  TODAS las cabeceras Set-Cookie por separado; Headers.get() solo
 *  devolvería una aunque el servidor mande varias. (La versión anterior
 *  usaba por error "getAll", que no existe — nunca llegaba a recoger nada,
 *  aunque tampoco debería haber roto nada por sí sola.)
 *
 *  Todo el "trocear" de la cookie va protegido: si la FCF manda algo con un
 *  formato inesperado, mejor seguir sin esa cookie que tirar abajo toda la
 *  petición con un valor de cabecera inválido. */
async function fetchSessionCookies(diag) {
  try {
    const resp = await fetch("https://www.fcf.cat/", { headers: UPSTREAM_HEADERS_PAGE });
    if (diag) { diag.pageStatus = resp.status; diag.pageContentType = resp.headers.get("content-type") || ""; }
    var raw = [];
    var getSetCookieExists = typeof resp.headers.getSetCookie === "function";
    if (diag) diag.getSetCookieSupported = getSetCookieExists;
    try {
      raw = getSetCookieExists ? resp.headers.getSetCookie() : [];
    } catch (e2) {
      raw = [];
    }
    if (diag) diag.rawSetCookieHeaders = raw;
    var pairs = raw
      .map(function (c) { return String(c).split(";")[0].trim(); })
      // Solo nombre=valor con caracteres seguros para una cabecera HTTP —
      // cualquier cosa rara (saltos de línea, comillas sueltas...) se descarta.
      .filter(function (c) { return /^[A-Za-z0-9_\-]+=[^\s;]*$/.test(c); });
    if (diag) diag.acceptedCookiePairs = pairs;
    return pairs.join("; ");
  } catch (e) {
    if (diag) diag.pageFetchError = String((e && e.message) || e);
    return "";
  }
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response("", { status: 204, headers: CORS_HEADERS });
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

    // Modo diagnóstico (añadir &debug=1 a la URL del Worker): en vez de
    // reenviar la respuesta final, devuelve un informe de cada paso — qué
    // cookies se recogieron de la portada (si alguna) y qué devolvió de
    // verdad la llamada a la API, para dejar de adivinar a ciegas.
    const debugMode = url.searchParams.get("debug") === "1";
    const diag = debugMode ? {} : null;

    try {
      const isApi = parsed.pathname.indexOf("/api/") === 0;
      let headers = UPSTREAM_HEADERS_API;
      if (isApi) {
        const cookie = await fetchSessionCookies(diag);
        headers = Object.assign({}, UPSTREAM_HEADERS_API, {
          Cookie: ["NEXT_LOCALE=ca", cookie].filter(Boolean).join("; ")
        });
        if (diag) diag.cookieSentToApi = headers.Cookie;
      }
      const upstream = await fetch(target, { headers: headers });
      const body = await upstream.text();
      // Nunca reenviar el content-type de la FCF tal cual: si viniera con un
      // valor inesperado (poco probable, pero ya nos ha sorprendido antes),
      // podría romper la respuesta en el navegador del cliente. Solo se deja
      // pasar si es un JSON o texto "normal"; si no, se usa un valor seguro.
      var upstreamType = "";
      try { upstreamType = upstream.headers.get("content-type") || ""; } catch (e3) { upstreamType = ""; }
      var safeType = /^(application\/json|text\/)/i.test(upstreamType) ? upstreamType : "application/json";

      if (diag) {
        diag.apiStatus = upstream.status;
        diag.apiContentType = upstreamType;
        diag.apiBodyLength = body.length;
        diag.apiBodySnippet = body.slice(0, 300);
        return json(200, diag);
      }

      return new Response(body, {
        status: upstream.status,
        headers: Object.assign({ "Content-Type": safeType }, CORS_HEADERS)
      });
    } catch (e) {
      if (diag) {
        diag.caughtError = String((e && e.message) || e);
        return json(200, diag);
      }
      return json(502, { error: "No se pudo contactar con fcf.cat", detail: String((e && e.message) || e) });
    }
  }
};
