"use strict";

/**
 * nouFutbolCAT — browser-proxy (opción 2 del proxy FCF)
 *
 * Por qué existe: cf-worker.js (el proxy sobre Cloudflare Workers) imita
 * cabeceras de navegador a mano, pero la FCF sigue bloqueando sus
 * peticiones de forma cambiante (403 → 202 vacío → 404 vacío, siempre con
 * el cuerpo a 0 bytes) — un patrón que apunta a un sistema de puntuación
 * de bots (huella TLS, reputación de IP de Cloudflare compartida...), no a
 * una regla fija de cabeceras que se pueda satisfacer copiándolas.
 *
 * Este servicio usa un Chromium real (Playwright) en vez de fetch() de
 * servidor: la petición a /api/... sale DESDE DENTRO de una página ya
 * cargada de www.fcf.cat (page.evaluate + fetch), así que Chromium añade
 * solo, de verdad, las cabeceras Sec-Fetch-(Site/Mode/Dest), Referer y
 * cookies — y la huella
 * TLS es la de un navegador real, porque lo es. Nada que imitar a mano.
 *
 * Mismo contrato que cf-worker.js para no tener que tocar app.js:
 *   GET /?url=<endpoint fcf.cat, encodeURIComponent>&key=<PROXY_SECRET>[&debug=1]
 *
 * PROXY_SECRET (variable de entorno, obligatoria en producción): este
 * servicio corre en una URL de Cloud Run pública — sin esto, cualquiera
 * que la descubra podría hacer que lancemos navegadores sin parar y nos
 * disparara la factura. No es "seguridad" de verdad (la clave viaja en el
 * app.js público, visible para cualquiera que abra las herramientas de
 * desarrollador) — es solo una valla contra bots/crawlers genéricos que
 * escanean URLs de Cloud Run al azar, igual de "secreta" que la propia URL
 * del proxy de Cloudflare lo ha sido hasta ahora.
 */

const express = require("express");
const { chromium } = require("playwright");

const ALLOWED_ORIGIN = "https://www.fcf.cat";
const PORT = process.env.PORT || 8080;
const PROXY_SECRET = process.env.PROXY_SECRET || "";
const REWARM_INTERVAL_MS = 20 * 60 * 1000; // 20 min: refresca la sesión/cookies de vez en cuando
const NAV_TIMEOUT_MS = 15000;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const app = express();
app.use(function (req, res, next) {
  // Cabeceras CORS en query string, no en cabeceras custom: así el
  // navegador nunca necesita un preflight OPTIONS para esto.
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Methods", "GET");
  next();
});

let browserPromise = null;
let warmPage = null;
let warmedAt = 0;
// Serializa el "calentado" de la página: si llegan varias peticiones a la
// vez con la página todavía sin preparar (arranque en frío de Cloud Run),
// que esperen todas a la MISMA promesa en vez de lanzar varias páginas o
// varias navegaciones a la portada en paralelo.
let warmingPromise = null;

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      headless: true,
      // Oculta la señal de automatización más básica y común que miran
      // los sistemas antibots (navigator.webdriver, ver también el
      // addInitScript más abajo, que es la parte que de verdad lo logra).
      args: ["--disable-blink-features=AutomationControlled"]
    });
  }
  return browserPromise;
}

/** Abre una página nueva, visita la portada de fcf.cat de verdad (como
 *  quien abre la web antes de que su JS pida ningún dato) y la deja lista
 *  para reutilizar. No hay nada que "cosechar" a mano — las cookies que
 *  la FCF deje quedan automáticamente en el contexto del navegador y
 *  Chromium las adjunta solo en las siguientes peticiones del mismo
 *  contexto, exactamente igual que en un navegador de verdad. */
async function warmUp() {
  const browser = await getBrowser();
  if (warmPage) { try { await warmPage.close(); } catch (e) { /* ya cerrada o rota, seguimos */ } }

  const context = await browser.newContext({ userAgent: UA, locale: "ca-ES" });
  const page = await context.newPage();
  await page.addInitScript(function () {
    Object.defineProperty(navigator, "webdriver", { get: function () { return undefined; } });
  });
  // "load" en vez de "networkidle": muchas webs nunca quedan "sin tráfico
  // de red" de verdad (analíticas, trackers con sondeo continuo), así que
  // "networkidle" podía agotar el timeout entero sin motivo. Con "load" ya
  // ha terminado de cargar el documento y sus recursos — de sobra para que
  // cualquier cookie de sesión que la FCF quiera dejar ya esté puesta.
  await page.goto("https://www.fcf.cat/", { waitUntil: "load", timeout: NAV_TIMEOUT_MS });

  warmPage = page;
  warmedAt = Date.now();
  return warmPage;
}

async function getWarmPage() {
  const stale = !warmPage || (Date.now() - warmedAt > REWARM_INTERVAL_MS);
  if (!stale) return warmPage;
  if (!warmingPromise) {
    warmingPromise = warmUp().finally(function () { warmingPromise = null; });
  }
  return warmingPromise;
}

/** Pide target DESDE DENTRO de la página ya cargada (page.evaluate+fetch),
 *  nunca desde fuera: así sale con las cabeceras Sec-Fetch-(Site/Mode/
 *  Dest), Referer y cookies que el propio Chromium añade solo, igual que si fuese la
 *  propia web de la FCF pidiendo sus datos. Si la página "calentada" ha
 *  muerto (contexto cerrado, navegador caído...) se relanza UNA vez antes
 *  de rendirse — un segundo intento con sesión completamente fresca, no
 *  un reintento ciego de la misma petición rota. */
async function fetchViaRealBrowser(target, diag) {
  for (var attempt = 1; attempt <= 2; attempt++) {
    try {
      const page = await getWarmPage();
      const result = await page.evaluate(async function (url) {
        try {
          const res = await fetch(url, { headers: { Accept: "*/*" } });
          const text = await res.text();
          return { ok: res.ok, status: res.status, contentType: res.headers.get("content-type") || "", body: text };
        } catch (e) {
          return { ok: false, status: 0, contentType: "", body: "", error: String((e && e.message) || e) };
        }
      }, target);
      if (diag) diag.attempts.push({ attempt: attempt, status: result.status, bytes: (result.body || "").length, contentType: result.contentType, error: result.error || null });
      if (result.ok && result.body && result.body.trim().length > 0) return result;
      // Cuerpo vacío o fallo real: fuerza un recalentado antes del
      // siguiente intento (sesión nueva, no la misma página rota).
      warmPage = null;
    } catch (e) {
      if (diag) diag.attempts.push({ attempt: attempt, error: String((e && e.message) || e) });
      warmPage = null;
    }
  }
  return { ok: false, status: 0, contentType: "", body: "" };
}

function checkSecret(req) {
  if (!PROXY_SECRET) return true; // sin secreto configurado = sin comprobación (solo para pruebas locales, nunca en Cloud Run real)
  return req.query.key === PROXY_SECRET;
}

app.get("/health", function (req, res) { res.status(200).json({ ok: true, warmedAgoMs: warmPage ? Date.now() - warmedAt : null }); });

app.get("/", async function (req, res) {
  if (!checkSecret(req)) return res.status(403).json({ error: "forbidden" });

  const target = req.query.url;
  if (!target) return res.status(400).json({ error: "Falta el parámetro 'url'" });

  let parsed;
  try { parsed = new URL(target); } catch (e) { return res.status(400).json({ error: "URL inválida" }); }
  if (parsed.origin !== ALLOWED_ORIGIN) {
    return res.status(403).json({ error: "Este proxy solo reenvía peticiones a " + ALLOWED_ORIGIN });
  }

  const debugMode = req.query.debug === "1";
  const diag = debugMode ? { attempts: [] } : null;

  try {
    const result = await fetchViaRealBrowser(parsed.toString(), diag);

    if (debugMode) {
      diag.ok = result.ok;
      diag.finalStatus = result.status;
      diag.finalBytes = (result.body || "").length;
      diag.warmedAgoMs = warmPage ? Date.now() - warmedAt : null;
      return res.status(200).json(diag);
    }

    if (!result.ok) {
      return res.status(502).json({ error: "upstream_failed", hint: "Ni con un navegador real se consiguió una respuesta con datos. Prueba &debug=1 para ver el detalle." });
    }

    const safeType = /^(application\/json|text\/)/i.test(result.contentType) ? result.contentType : "application/json";
    res.status(200).set("Content-Type", safeType).send(result.body);
  } catch (e) {
    const detail = String((e && e.message) || e);
    if (diag) { diag.caughtError = detail; return res.status(200).json(diag); }
    res.status(502).json({ error: "No se pudo contactar con fcf.cat", detail: detail });
  }
});

app.listen(PORT, function () {
  console.log("fcf browser-proxy escuchando en el puerto " + PORT);
  // Calienta una página desde el arranque: así la primera petición real
  // que llegue no tiene que esperar también la navegación a la portada.
  warmUp().catch(function (e) { console.warn("Calentado inicial falló (se reintentará en la primera petición):", e); });
});
