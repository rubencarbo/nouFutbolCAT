/**
 * functions/index.js — nouFutbolCAT
 *
 * Proxy propio para la API pública de fcf.cat: fcf.cat no envía cabeceras
 * CORS, así que un navegador nunca puede leer su respuesta directamente
 * (ni siquiera aunque el status sea 200 OK). Antes se rodeaba esto con
 * proxies CORS públicos gratuitos (proxy.cors.sh, allorigins.win,
 * corsproxy.io) — todos ellos han empezado a fallar a la vez (uno exige
 * clave, otro está caído, otro da 500), porque ese es el problema de
 * depender de terceros gratuitos: pueden romperse sin aviso en cualquier
 * momento. Esta función corre en nuestro propio servidor: pide a fcf.cat
 * como servidor-a-servidor (ahí CORS no existe, es solo una restricción de
 * navegador) y devuelve la respuesta con las cabeceras CORS que sí
 * necesita el navegador.
 *
 * Solo deja pasar peticiones a www.fcf.cat (whitelist de origen) para que
 * esto no se pueda usar como proxy abierto hacia cualquier URL.
 */
const { onRequest } = require("firebase-functions/v2/https");
const { parse: parseHtml } = require("node-html-parser");

const ALLOWED_ORIGIN = "https://www.fcf.cat";

/**
 * La página fcf.cat/ca/clubs?search=... no tiene una API JSON aparte: los
 * resultados vienen ya renderizados dentro del HTML (Next.js SSR). Cada
 * resultado es un <a href="/ca/clubs/{id}"> que contiene un <span> con el
 * nombre y un <img> con el escudo. El enlace del menú de navegación
 * ("/ca/clubs", sin id detrás) no matchea porque exigimos la barra final.
 */
function extractClubs(html) {
  const root = parseHtml(html);
  const cards = root.querySelectorAll('a[href^="/ca/clubs/"]');
  return cards
    .map((a) => {
      const href = a.getAttribute("href") || "";
      const idMatch = href.match(/\/ca\/clubs\/([^/?#]+)/);
      const id = idMatch ? idMatch[1] : null;
      const nameEl = a.querySelector("span");
      const name = nameEl ? nameEl.text.trim() : "";
      const imgEl = a.querySelector("img");
      const escudoUrl = imgEl ? imgEl.getAttribute("src") : null;
      return { id, name, escudoUrl };
    })
    .filter((c) => c.id && c.name);
}

exports.fcfProxy = onRequest({ region: "europe-west1", cors: true, maxInstances: 10 }, async (req, res) => {
  // "cors: true" ya añade Access-Control-Allow-Origin y gestiona el
  // preflight OPTIONS automáticamente, pero lo fijamos también a mano por
  // si acaso — es una lectura pública de datos de fútbol, sin nada
  // sensible, así que "*" es correcto aquí (igual que las reglas de
  // Firestore ya públicas de config/appDefaults, config/milestones, etc).
  res.set("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") {
    res.set("Access-Control-Allow-Methods", "GET");
    res.set("Access-Control-Allow-Headers", "Content-Type, Accept");
    res.status(204).send("");
    return;
  }

  const target = req.query.url;
  if (!target || typeof target !== "string") {
    res.status(400).json({ error: "Falta el parámetro 'url'" });
    return;
  }

  let parsed;
  try {
    parsed = new URL(target);
  } catch (e) {
    res.status(400).json({ error: "URL inválida" });
    return;
  }
  if (parsed.origin !== ALLOWED_ORIGIN) {
    res.status(403).json({ error: "Este proxy solo reenvía peticiones a " + ALLOWED_ORIGIN });
    return;
  }

  const wantsClubsParse = req.query.parse === "clubs";

  try {
    const upstream = await fetch(target, {
      headers: { Accept: wantsClubsParse ? "text/html" : "application/json" },
    });
    const body = await upstream.text();

    if (wantsClubsParse) {
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: "fcf.cat devolvió " + upstream.status });
        return;
      }
      let clubs;
      try {
        clubs = extractClubs(body);
      } catch (e) {
        res.status(502).json({ error: "No se pudo interpretar el HTML de fcf.cat", detail: String((e && e.message) || e) });
        return;
      }
      res.set("Content-Type", "application/json");
      res.status(200).json(clubs);
      return;
    }

    res.status(upstream.status);
    res.set("Content-Type", upstream.headers.get("content-type") || "application/json");
    res.send(body);
  } catch (e) {
    res.status(502).json({ error: "No se pudo contactar con fcf.cat", detail: String((e && e.message) || e) });
  }
});
