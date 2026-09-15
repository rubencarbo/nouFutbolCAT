/**
 * NouFutbolCAT — app.js
 */
(function () {
  "use strict";
  if (typeof Vue === "undefined") {
    document.body.innerHTML = "<p style='padding:2rem;font-family:sans-serif'>Error: Vue no cargado.</p>";
    return;
  }

  var STORAGE_KEY = "newfutbolcat_user";
  var PREFS_KEY = "newfutbolcat_prefs";
  var VISITS_KEY = "newfutbolcat_visits"; // contador de visitas a la web (uso futuro)
  var FCF_BASE = "https://www.fcf.cat/api/competition";
  var FCF_ACTA = "https://www.fcf.cat/api/acta/";
  var ESCUDO_BASE = "https://files.fcf.cat/escudos/clubes/escudos/";

  var ALLOWED_SEASONS = { "21": true, "22": true }; // 2025-26, 2026-27
  var DISC_ORDER = ["19308237", "19308233", "19308235", "19308236"]; // Femení, 11, 7, Sala
  var DISC_ALLOW = { "19308237": true, "19308233": true, "19308235": true, "19308236": true };
  var COMP_EXCLUDE = /\b(COPA|PROMOCI[OÓ]|TORNEIG|CAMPIONAT|MEMORIAL)\b/i;

  var CORS_PROXIES = [
    function (url) { return "https://proxy.cors.sh/" + url; },
    function (url) { return "https://api.allorigins.win/raw?url=" + encodeURIComponent(url); },
    function (url) { return url; }
  ];

  var THEMES = [
    { id: "rose", label: "Rose", accent: "#e11d48", accent2: "#be123c" },
    { id: "ocean", label: "Ocean", accent: "#0284c7", accent2: "#0369a1" },
    { id: "forest", label: "Forest", accent: "#059669", accent2: "#047857" },
    { id: "violet", label: "Violet", accent: "#7c3aed", accent2: "#6d28d9" },
    { id: "teletexto", label: "Teletexto", accent: "#00ff00", accent2: "#ffff00" }
  ];

  /** Diseños de layout de la app (estructura completa). Más adelante se añaden más. */
  var LAYOUTS = [
    {
      id: "standard",
      label: "Standard",
      desc: "Diseño actual: clasificación compacta, cards, tabs superiores"
    }
    // Más diseños (estructura completa distinta) se añadirán aquí
  ];

  // Compat: estilos legacy = layouts
  var STYLES = LAYOUTS.map(function (l) { return { id: l.id, label: l.label }; });

  var i18n = {
    es: {
      appName: "NoFutbolCAT", loading: "Cargando…", config: "Configuración",
      email: "Tu email", emailPlaceholder: "ejemplo@email.com",
      close: "Cerrar", exit: "Salir", addLeague: "Añadir liga", remove: "Eliminar",
      favorites: "Ligas favoritas", maxFavorites: "Máximo 5 ligas",
      noFavorites: "Aún no tienes ligas. Añade al menos una.",
      season: "Temporada", discipline: "Disciplina", competition: "Competición", group: "Grupo",
      select: "Selecciona…", language: "Idioma", theme: "Tema visual", layout: "Diseño de la app", darkMode: "Apariencia",
      modeLight: "Día", modeDusk: "Tarde", modeDark: "Noche",
      favTeam: "Equipo favorito", favTeamPlaceholder: "Ej: Ribes, C.D.",
      favTeamHint: "Lo resaltaremos en la clasificación y los resultados",
      favWallpaper: "Fondo de pantalla con su escudo", favWallpaperHint: "Solo disponible si hemos detectado tu equipo en alguna liga cargada",
      standings: "Clasificación", results: "Resultados", scorers: "Goleadores", calendar: "Calendario",
      pos: "Pos", team: "Equipo", played: "PJ", won: "PG", drawn: "PE", lost: "PP",
      gf: "GF", ga: "GC", gd: "DG", pts: "Pts", matchday: "Jornada", matchesGoals: "Partidos-goles",
      noData: "Sin datos disponibles", noMatches: "No hay partidos en esta jornada",
      noScorers: "Goleadores no disponibles aún",
      settingsHint: "Email, apariencia y hasta 5 ligas favoritas",
      splashTagline: "Fútbol catalán", openSettings: "Ajustes",
      required: "Completa temporada, disciplina, competición y grupo",
      invalidEmail: "Email no válido", alreadyAdded: "Esta liga ya está en favoritos", vs: "vs",
      acta: "Acta del partido", teamSheet: "Ficha del equipo", fieldInfo: "Campo de juego",
      form: "Forma", last5: "Últimos resultados", goals: "Goles", cards: "Tarjetas",
      referees: "Árbitros", openMaps: "Abrir en mapas", notAvailable: "No disponible",
      home: "Local", away: "Visitante", noEvents: "Sin eventos registrados", venue: "Campo",
      points: "Puntos", formDetail: "Últimos resultados", colMatches: "Partidos", colGoals: "Goles", clickResult: "Toca un resultado para ver el acta",
      confirmDelete: "¿Eliminar esta liga?", confirmDeleteHint: "Se quitará de tus favoritas.",
      cancel: "Cancelar", alias: "Alias", editAlias: "Editar alias", aliasPlaceholder: "Ej: Liga Hector Cubelles",
      saveAlias: "Guardar alias", myLeagues: "Mis ligas", layoutStyle: "Estilo de diseño", navHome: "Inicio", navMatches: "Partidos", navTable: "Tabla", navPlayers: "Goles", navProfile: "Ajustes", appStyle: "Estilo de diseño", styleStandard: "Standard", styleStyle: "Style"
    },
    cat: {
      appName: "NouFutbolCAT", loading: "Carregant…", config: "Configuració",
      email: "El teu email", emailPlaceholder: "exemple@email.com",
      close: "Tancar", exit: "Sortir", addLeague: "Afegir lliga", remove: "Eliminar",
      favorites: "Lligues preferides", maxFavorites: "Màxim 5 lligues",
      noFavorites: "Encara no tens lligues. Afegeix-ne almenys una.",
      season: "Temporada", discipline: "Disciplina", competition: "Competició", group: "Grup",
      select: "Selecciona…", language: "Idioma", theme: "Tema visual", layout: "Disseny de l'app", darkMode: "Aparença",
      modeLight: "Dia", modeDusk: "Tarda", modeDark: "Nit",
      favTeam: "Equip preferit", favTeamPlaceholder: "Ex: Ribes, C.D.",
      favTeamHint: "El destacarem a la classificació i als resultats",
      favWallpaper: "Fons de pantalla amb el seu escut", favWallpaperHint: "Només disponible si hem detectat el teu equip en alguna lliga carregada",
      standings: "Classificació", results: "Resultats", scorers: "Golejadors", calendar: "Calendari",
      pos: "Pos", team: "Equip", played: "PJ", won: "PG", drawn: "PE", lost: "PP",
      gf: "GF", ga: "GC", gd: "DG", pts: "Pts", matchday: "Jornada", matchesGoals: "Partits-gols",
      noData: "Sense dades disponibles", noMatches: "No hi ha partits en aquesta jornada",
      noScorers: "Golejadors no disponibles encara",
      settingsHint: "Email, aparença i fins a 5 lligues preferides",
      splashTagline: "Futbol català", openSettings: "Ajustos",
      required: "Completa temporada, disciplina, competició i grup",
      invalidEmail: "Email no vàlid", alreadyAdded: "Aquesta lliga ja és a preferits", vs: "vs",
      acta: "Acta del partit", teamSheet: "Fitxa de l'equip", fieldInfo: "Camp de joc",
      form: "Forma", last5: "Últims resultats", goals: "Gols", cards: "Targetes",
      referees: "Àrbitres", openMaps: "Obrir als mapes", notAvailable: "No disponible",
      home: "Local", away: "Visitant", noEvents: "Sense esdeveniments registrats", venue: "Camp",
      points: "Punts", formDetail: "Últims resultats", colMatches: "Partits", colGoals: "Gols", clickResult: "Toca un resultat per veure l'acta",
      confirmDelete: "Eliminar aquesta lliga?", confirmDeleteHint: "Es traurà de les teves preferides.",
      cancel: "Cancel·lar", alias: "Àlies", editAlias: "Editar àlies", aliasPlaceholder: "Ex: Lliga Hector Cubelles",
      saveAlias: "Desar àlies", myLeagues: "Les meves lligues", layoutStyle: "Estil de disseny", navHome: "Inici", navMatches: "Partits", navTable: "Taula", navPlayers: "Gols", navProfile: "Ajustos", appStyle: "Estil de disseny", styleStandard: "Standard", styleStyle: "Style"
    }
  };

  function fcfFetch(urlOrPath) {
    var url = urlOrPath.indexOf("http") === 0 ? urlOrPath : FCF_BASE + urlOrPath;
    var i = 0;
    function tryNext() {
      if (i >= CORS_PROXIES.length) return Promise.reject(new Error("Network error"));
      var full = CORS_PROXIES[i++](url);
      return fetch(full, { headers: { Accept: "application/json" }, mode: "cors" })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then(function (data) {
          if (data == null) throw new Error("Empty");
          return data;
        })
        .catch(function () { return tryNext(); });
    }
    return tryNext();
  }

  function escudoUrl(filename) {
    if (!filename) return null;
    return ESCUDO_BASE + filename;
  }

  /** Normaliza un nombre de equipo para comparar sin distinguir mayúsculas,
   *  acentos ni puntuación ("RIBES, C.D." ~ "ribes cd"). */
  function normalizeTeamName(s) {
    return (s || "").toString().toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[.,]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /** Compara de forma flexible (coincidencia exacta o parcial) el nombre de un
   *  equipo cualquiera con el nombre de equipo favorito guardado por el usuario. */
  function teamNameMatches(name, favoriteName) {
    var a = normalizeTeamName(name);
    var b = normalizeTeamName(favoriteName);
    if (!a || !b) return false;
    return a === b || a.indexOf(b) !== -1 || b.indexOf(a) !== -1;
  }

  function computeStandings(partidosByJornada) {
    var table = {};
    function ensure(id, name, escudo) {
      if (!table[id]) {
        table[id] = { id: id, name: name, escudo: escudo, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 };
      }
    }
    Object.keys(partidosByJornada || {}).forEach(function (k) {
      (partidosByJornada[k] || []).forEach(function (m) {
        var gc = parseInt(m.GOLES_CASA, 10) || 0;
        var gf = parseInt(m.GOLES_FUERA, 10) || 0;
        var isPlayed = m.CERRADA === "1" || m.ESTADO === "2" || m.ESTADO === "1";
        ensure(m.CODEQUIPO_CASA, m.NOMBRE_CASA, m.ESCUDO_CASA);
        ensure(m.CODEQUIPO_FUERA, m.NOMBRE_FUERA, m.ESCUDO_FUERA);
        if (!isPlayed && gc === 0 && gf === 0) return;
        var home = table[m.CODEQUIPO_CASA];
        var away = table[m.CODEQUIPO_FUERA];
        home.pj++; away.pj++;
        home.gf += gc; home.gc += gf; away.gf += gf; away.gc += gc;
        if (gc > gf) { home.g++; home.pts += 3; away.p++; }
        else if (gc < gf) { away.g++; away.pts += 3; home.p++; }
        else { home.e++; away.e++; home.pts += 1; away.pts += 1; }
      });
    });
    return Object.keys(table).map(function (k) {
      var t = table[k]; t.dg = t.gf - t.gc; return t;
    }).sort(function (a, b) { return b.pts - a.pts || b.dg - a.dg || b.gf - a.gf; });
  }

  function formLast5(partidosByJornada, teamId) {
    var results = [];
    var keys = Object.keys(partidosByJornada || {}).map(Number).sort(function (a, b) { return b - a; });
    for (var i = 0; i < keys.length && results.length < 5; i++) {
      var matches = partidosByJornada[String(keys[i])] || [];
      for (var j = 0; j < matches.length && results.length < 5; j++) {
        var m = matches[j];
        var gc = parseInt(m.GOLES_CASA, 10) || 0;
        var gf = parseInt(m.GOLES_FUERA, 10) || 0;
        var isPlayed = m.CERRADA === "1" || m.ESTADO === "1" || m.ESTADO === "2" || gc + gf > 0;
        if (!isPlayed) continue;
        var isHome = String(m.CODEQUIPO_CASA) === String(teamId);
        var isAway = String(m.CODEQUIPO_FUERA) === String(teamId);
        if (!isHome && !isAway) continue;
        var r;
        if (gc === gf) r = "D";
        else if (isHome) r = gc > gf ? "W" : "L";
        else r = gf > gc ? "W" : "L";
        results.push({ r: r, match: m, isHome: isHome, jornada: keys[i] });
      }
    }
    while (results.length < 5) results.push({ r: "-", match: null, isHome: false, jornada: null });
    return results;
  }

  function applyTheme(themeId, mode, layoutId) {
    var theme = THEMES[0];
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].id === themeId) { theme = THEMES[i]; break; }
    }
    var layout = layoutId || "standard";
    var root = document.documentElement;
    root.setAttribute("data-theme", theme.id);
    root.setAttribute("data-mode", mode || "light");
    root.setAttribute("data-layout", layout);
    root.setAttribute("data-style", layout); // compat con markup legacy style-*
    root.style.setProperty("--accent", theme.accent);
    root.style.setProperty("--accent2", theme.accent2);
  }

  var createApp = Vue.createApp, ref = Vue.ref, computed = Vue.computed, watch = Vue.watch, onMounted = Vue.onMounted;

  createApp({
    setup: function () {
      var lang = ref(localStorage.getItem("newfutbolcat_lang") || "cat");
      var t = computed(function () { return i18n[lang.value] || i18n.cat; });
      var splash = ref(true);
      var showConfig = ref(false);
      var loading = ref(false);
      var error = ref(null);
      var email = ref("");
      var favoritas = ref([]);
      var favoriteTeam = ref(""); // nombre del equipo favorito, escrito por el usuario
      var favoriteTeamEscudo = ref(""); // escudo detectado automáticamente al encontrar ese equipo en alguna liga cargada
      var useFavoriteWallpaper = ref(false); // fondo de pantalla con el escudo del equipo favorito
      var activeLeagueIdx = ref(0);
      var darkMode = ref(false); // deprecated, se mantiene solo para migrar prefs antiguas
      var colorMode = ref("light"); // "light" | "dusk" | "dark"
      var COLOR_MODES = ["light", "dusk", "dark"];
      var themeId = ref("rose");
      var layoutId = ref("standard");
      var styleId = ref("standard");

      var temporadas = ref([]);
      var disciplinas = ref([]);
      var competicions = ref([]);
      var grupos = ref([]);
      var selTemporada = ref("");
      var selDisciplina = ref("");
      var selCompeticio = ref("");
      var selGrupo = ref("");
      var activeTab = ref("standings");
      var partidos = ref({});
      var standings = ref([]);
      var selectedJornada = ref("1");

      var modalType = ref(null);
      var modalLoading = ref(false);
      var modalData = ref(null);
      var confirmDeleteIdx = ref(null);
      var aliasEditIdx = ref(null);
      var aliasDraft = ref("");

      var jornadas = computed(function () {
        return Object.keys(partidos.value).map(Number).sort(function (a, b) { return a - b; }).map(String);
      });
      var activeLeague = computed(function () {
        return favoritas.value[activeLeagueIdx.value] || null;
      });
      var favoriteWallpaperUrl = computed(function () {
        if (!useFavoriteWallpaper.value || !favoriteTeamEscudo.value) return null;
        return escudoUrl(favoriteTeamEscudo.value);
      });
      var leagueTitle = computed(function () {
        var l = activeLeague.value;
        if (!l) return "";
        return l.alias || (l.competicioLabel + " · " + l.grupLabel);
      });
      var currentMatches = computed(function () {
        return partidos.value[selectedJornada.value] || [];
      });

      /** Calendario: todos los partidos ordenados por fecha, agrupados por día */
      var calendarGroups = computed(function () {
        var all = [];
        Object.keys(partidos.value || {}).forEach(function (j) {
          (partidos.value[j] || []).forEach(function (m) {
            all.push(m);
          });
        });
        all.sort(function (a, b) {
          var da = new Date(String(a.COMIENZO1 || "").replace(" ", "T")).getTime() || 0;
          var db = new Date(String(b.COMIENZO1 || "").replace(" ", "T")).getTime() || 0;
          return da - db;
        });
        var groups = [];
        var map = {};
        all.forEach(function (m) {
          var raw = String(m.COMIENZO1 || "");
          var dayKey = raw.slice(0, 10); // YYYY-MM-DD
          if (!dayKey || dayKey.length < 8) dayKey = "s/f";
          if (!map[dayKey]) {
            map[dayKey] = { date: dayKey, matches: [] };
            groups.push(map[dayKey]);
          }
          map[dayKey].matches.push(m);
        });
        return groups;
      });

      function formatDayHeader(dayKey) {
        if (!dayKey || dayKey === "s/f") return "—";
        var d = new Date(dayKey + "T12:00:00");
        if (isNaN(d.getTime())) return dayKey;
        try {
          return d.toLocaleDateString(lang.value === "cat" ? "ca-ES" : "es-ES", {
            weekday: "short", day: "numeric", month: "short", year: "numeric"
          });
        } catch (e) { return dayKey; }
      }

      var themes = THEMES;
      var layouts = LAYOUTS;
      var styles = STYLES;

      var visitCount = ref(0);
      /** Contador de visitas a la web. Se incrementa una vez por carga de la
       *  página (onMounted) y se persiste en localStorage. De momento solo se
       *  guarda para uso futuro (aún no se muestra en ningún sitio). */
      function trackVisit() {
        var current = parseInt(localStorage.getItem(VISITS_KEY), 10) || 0;
        current += 1;
        localStorage.setItem(VISITS_KEY, String(current));
        visitCount.value = current;
        return current;
      }

      function loadPrefs() {
        try {
          var raw = localStorage.getItem(PREFS_KEY);
          if (!raw) return;
          var p = JSON.parse(raw);
          if (p.themeId) themeId.value = p.themeId;
          if (typeof p.colorMode === "string" && COLOR_MODES.indexOf(p.colorMode) !== -1) {
            colorMode.value = p.colorMode;
          } else if (typeof p.darkMode === "boolean") {
            // Migración desde el antiguo interruptor binario día/noche
            colorMode.value = p.darkMode ? "dark" : "light";
          }
          if (typeof p.useFavoriteWallpaper === "boolean") useFavoriteWallpaper.value = p.useFavoriteWallpaper;
          // layoutId es el diseño de estructura; styleId legacy se migra
          var ly = p.layoutId || p.styleId || "standard";
          layoutId.value = ly;
          styleId.value = ly;
        } catch (e) {}
        applyTheme(themeId.value, colorMode.value, layoutId.value);
      }
      function savePrefs() {
        localStorage.setItem(PREFS_KEY, JSON.stringify({
          themeId: themeId.value,
          colorMode: colorMode.value,
          useFavoriteWallpaper: useFavoriteWallpaper.value,
          layoutId: layoutId.value,
          styleId: layoutId.value
        }));
        styleId.value = layoutId.value;
        applyTheme(themeId.value, colorMode.value, layoutId.value);
      }
      function setTheme(id) { themeId.value = id; savePrefs(); }
      function setLayout(id) { layoutId.value = id; styleId.value = id; savePrefs(); }
      function setStyle(id) { setLayout(id); }
      function setColorMode(m) {
        if (COLOR_MODES.indexOf(m) === -1) return;
        colorMode.value = m;
        savePrefs();
      }
      function toggleFavoriteWallpaper() {
        useFavoriteWallpaper.value = !useFavoriteWallpaper.value;
        savePrefs();
      }

      function loadUser() {
        try {
          var raw = localStorage.getItem(STORAGE_KEY);
          if (!raw) return false;
          var data = JSON.parse(raw);
          email.value = data.email || "";
          favoriteTeam.value = data.favoriteTeam || "";
          favoriteTeamEscudo.value = data.favoriteTeamEscudo || "";
          favoritas.value = (data.favoritas || []).map(function (f) {
            if (!f.alias) f.alias = "";
            return f;
          });
          return !!(data.email && data.favoritas && data.favoritas.length);
        } catch (e) { return false; }
      }
      function saveUser() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          email: email.value.trim(),
          favoritas: favoritas.value,
          favoriteTeam: (favoriteTeam.value || "").trim(),
          favoriteTeamEscudo: favoriteTeamEscudo.value || ""
        }));
      }

      function loadTemporadas() {
        return fcfFetch("/temporadas").then(function (data) {
          temporadas.value = (data || []).filter(function (x) {
            return ALLOWED_SEASONS[String(x.value)];
          });
          if (temporadas.value.length && !selTemporada.value) {
            selTemporada.value = temporadas.value[0].value;
          }
        });
      }
      function loadDisciplinas() {
        return fcfFetch("/disciplines").then(function (data) {
          var map = {};
          (data || []).forEach(function (d) { map[String(d.value)] = d; });
          var ordered = [];
          DISC_ORDER.forEach(function (id) {
            if (map[id]) ordered.push(map[id]);
          });
          disciplinas.value = ordered;
          if (ordered.length && !selDisciplina.value) {
            selDisciplina.value = ordered[0].value; // Femení primero
          }
        });
      }
      function loadCompeticions() {
        competicions.value = []; grupos.value = []; selCompeticio.value = ""; selGrupo.value = "";
        if (!selTemporada.value || !selDisciplina.value) return Promise.resolve();
        return fcfFetch("/competicions?disciplinaId=" + selDisciplina.value + "&temporada=" + selTemporada.value)
          .then(function (data) {
            competicions.value = (data || []).filter(function (c) {
              return !COMP_EXCLUDE.test(c.label || "");
            });
          })
          .catch(function () { competicions.value = []; });
      }
      function loadGrupos() {
        grupos.value = []; selGrupo.value = "";
        if (!selCompeticio.value) return Promise.resolve();
        return fcfFetch("/grupos?competicioId=" + selCompeticio.value)
          .then(function (data) { grupos.value = data || []; })
          .catch(function () { grupos.value = []; });
      }
      watch(selTemporada, function () { loadCompeticions(); });
      watch(selDisciplina, function () { loadCompeticions(); });
      watch(selCompeticio, function () { loadGrupos(); });

      function labelOf(list, value) {
        for (var i = 0; i < list.length; i++) if (list[i].value === value) return list[i].label;
        return value;
      }

      function addFavorite() {
        error.value = null;
        var em = email.value.trim();
        if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
          error.value = t.value.invalidEmail; return;
        }
        if (!selTemporada.value || !selDisciplina.value || !selCompeticio.value || !selGrupo.value) {
          error.value = t.value.required; return;
        }
        if (favoritas.value.length >= 5) { error.value = t.value.maxFavorites; return; }
        var key = selTemporada.value + "-" + selCompeticio.value + "-" + selGrupo.value;
        for (var i = 0; i < favoritas.value.length; i++) {
          if (favoritas.value[i].key === key) { error.value = t.value.alreadyAdded; return; }
        }
        favoritas.value.push({
          key: key,
          alias: "",
          temporadaId: selTemporada.value, temporadaLabel: labelOf(temporadas.value, selTemporada.value),
          disciplinaId: selDisciplina.value, disciplinaLabel: labelOf(disciplinas.value, selDisciplina.value),
          competicioId: selCompeticio.value, competicioLabel: labelOf(competicions.value, selCompeticio.value),
          grupId: selGrupo.value, grupLabel: labelOf(grupos.value, selGrupo.value)
        });
        saveUser();
        activeLeagueIdx.value = favoritas.value.length - 1;
        selGrupo.value = "";
        loadLeagueData();
      }

      function requestRemove(idx) { confirmDeleteIdx.value = idx; }
      function cancelRemove() { confirmDeleteIdx.value = null; }
      function confirmRemove() {
        var idx = confirmDeleteIdx.value;
        confirmDeleteIdx.value = null;
        if (idx == null) return;
        favoritas.value.splice(idx, 1);
        if (activeLeagueIdx.value >= favoritas.value.length) {
          activeLeagueIdx.value = Math.max(0, favoritas.value.length - 1);
        }
        saveUser();
        if (favoritas.value.length) loadLeagueData();
        else {
          partidos.value = {};
          standings.value = [];
        }
      }

      function startEditAlias(idx) {
        aliasEditIdx.value = idx;
        aliasDraft.value = favoritas.value[idx].alias || "";
      }
      function saveAlias() {
        var idx = aliasEditIdx.value;
        if (idx == null) return;
        favoritas.value[idx].alias = (aliasDraft.value || "").trim();
        aliasEditIdx.value = null;
        aliasDraft.value = "";
        saveUser();
      }
      function cancelAlias() {
        aliasEditIdx.value = null;
        aliasDraft.value = "";
      }

      function exitConfig() {
        error.value = null;
        if (!favoritas.value.length) {
          error.value = t.value.noFavorites;
          return;
        }
        if (email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
          error.value = t.value.invalidEmail;
          return;
        }
        saveUser();
        showConfig.value = false;
      }

      function updateFavoriteTeamEscudo() {
        if (!favoriteTeam.value) return;
        var found = null;
        for (var i = 0; i < standings.value.length; i++) {
          if (teamNameMatches(standings.value[i].name, favoriteTeam.value)) { found = standings.value[i].escudo; break; }
        }
        if (!found) {
          var keys = Object.keys(partidos.value || {});
          for (var k = 0; k < keys.length && !found; k++) {
            var arr = partidos.value[keys[k]] || [];
            for (var j = 0; j < arr.length; j++) {
              var m = arr[j];
              if (teamNameMatches(m.NOMBRE_CASA, favoriteTeam.value)) { found = m.ESCUDO_CASA; break; }
              if (teamNameMatches(m.NOMBRE_FUERA, favoriteTeam.value)) { found = m.ESCUDO_FUERA; break; }
            }
          }
        }
        if (found && found !== favoriteTeamEscudo.value) {
          favoriteTeamEscudo.value = found;
          saveUser();
        }
      }
      function isFavoriteTeam(name) {
        return !!favoriteTeam.value && teamNameMatches(name, favoriteTeam.value);
      }
      function saveFavoriteTeam() {
        favoriteTeam.value = (favoriteTeam.value || "").trim();
        saveUser();
        updateFavoriteTeamEscudo();
      }

      function loadLeagueData() {
        var league = activeLeague.value;
        if (!league) return;
        loading.value = true; error.value = null; partidos.value = {}; standings.value = [];
        fcfFetch("/partidos?grupId=" + league.grupId)
          .then(function (data) {
            partidos.value = data || {};
            standings.value = computeStandings(partidos.value);
            selectedJornada.value = jornadas.value[0] || "1";
            updateFavoriteTeamEscudo();
          })
          .catch(function (e) { error.value = String((e && e.message) || e); })
          .then(function () { loading.value = false; });
      }
      function selectLeague(idx) {
        activeLeagueIdx.value = Number(idx);
        loadLeagueData();
      }
      function formatDate(str) {
        if (!str) return "—";
        var d = new Date(String(str).replace(" ", "T"));
        if (isNaN(d.getTime())) return str;
        try {
          return d.toLocaleString(lang.value === "cat" ? "ca-ES" : "es-ES", {
            day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
          });
        } catch (e) { return str; }
      }
      function isPlayed(m) {
        return m.CERRADA === "1" || m.ESTADO === "1" || m.ESTADO === "2" ||
          (parseInt(m.GOLES_CASA, 10) || 0) + (parseInt(m.GOLES_FUERA, 10) || 0) > 0;
      }
      function teamForm(teamId) {
        return formLast5(partidos.value, teamId).map(function (x) { return x.r; });
      }
      function zoneClass(idx, total, pj) {
        // Sin partidos jugados (temporada sin empezar) o liga demasiado pequeña
        // para que tengan sentido las zonas: no pintar ninguna franja de color.
        if (!pj || total <= 6) return "";
        if (idx < 3) return "zone-champions";
        if (idx >= total - 3) return "zone-relegation";
        if (idx < 6) return "zone-europa";
        return "";
      }
      function teamFormFull(teamId) { return formLast5(partidos.value, teamId); }
      function leagueLabel(f) {
        return f.alias || (f.competicioLabel + " · " + f.grupLabel);
      }
      function closeModal() { modalType.value = null; modalData.value = null; modalLoading.value = false; }
      function openForm(teamId, teamName, escudo) {
        modalType.value = "form";
        modalLoading.value = false;
        modalData.value = { teamId: teamId, name: teamName, escudo: escudo, form: formLast5(partidos.value, teamId) };
      }
      function resultLabel(item) {
        if (!item || !item.match) return "—";
        var m = item.match;
        var gc = parseInt(m.GOLES_CASA, 10) || 0;
        var gf = parseInt(m.GOLES_FUERA, 10) || 0;
        if (item.isHome) return gc + "-" + gf + " vs " + m.NOMBRE_FUERA;
        return gf + "-" + gc + " vs " + m.NOMBRE_CASA;
      }
      function wdlLetter(item) {
        if (!item || item.r === "-") return "·";
        if (item.r === "W") return "G";
        if (item.r === "D") return "E";
        if (item.r === "L") return "P";
        return "·";
      }
      function openActa(m) {
        modalType.value = "acta";
        modalLoading.value = true;
        modalData.value = { match: m, acta: null };
        fcfFetch(FCF_ACTA + m.CODACTA)
          .then(function (acta) { modalData.value = { match: m, acta: acta }; })
          .catch(function () { modalData.value = { match: m, acta: null, error: true }; })
          .then(function () { modalLoading.value = false; });
      }
      function openTeam(teamId, teamName, escudo) {
        modalType.value = "team";
        modalLoading.value = false;
        var row = null;
        for (var i = 0; i < standings.value.length; i++) {
          if (String(standings.value[i].id) === String(teamId)) { row = standings.value[i]; break; }
        }
        var formFull = formLast5(partidos.value, teamId);
        var history = [];
        var keys = Object.keys(partidos.value).map(Number).sort(function (a, b) { return b - a; });
        for (var k = 0; k < keys.length && history.length < 10; k++) {
          var ms = partidos.value[String(keys[k])] || [];
          for (var j = 0; j < ms.length && history.length < 10; j++) {
            var m = ms[j];
            var isH = String(m.CODEQUIPO_CASA) === String(teamId);
            var isA = String(m.CODEQUIPO_FUERA) === String(teamId);
            if (!isH && !isA) continue;
            var gc = parseInt(m.GOLES_CASA, 10) || 0;
            var gf = parseInt(m.GOLES_FUERA, 10) || 0;
            var played = m.CERRADA === "1" || m.ESTADO === "1" || m.ESTADO === "2" || gc + gf > 0;
            var r = "-";
            if (played) {
              if (gc === gf) r = "D";
              else if (isH) r = gc > gf ? "W" : "L";
              else r = gf > gc ? "W" : "L";
            }
            history.push({ match: m, isHome: isH, jornada: keys[k], r: r });
          }
        }
        modalData.value = {
          teamId: teamId, name: teamName, escudo: escudo,
          standing: row, form: formFull.map(function (x) { return x.r; }), history: history
        };
      }
      function openField(m) {
        modalType.value = "field";
        modalLoading.value = false;
        var lat = parseFloat(m.LATITUD);
        var lng = parseFloat(m.LONGITUD);
        modalData.value = {
          name: (m.CAMPO || "").trim(),
          code: m.CODIGO_CAMPO,
          lat: isNaN(lat) ? null : lat,
          lng: isNaN(lng) ? null : lng,
          mapsUrl: (!isNaN(lat) && !isNaN(lng))
            ? "https://www.google.com/maps?q=" + lat + "," + lng
            : "https://www.google.com/maps/search/" + encodeURIComponent((m.CAMPO || "").trim())
        };
      }

      onMounted(function () {
        loadPrefs();
        trackVisit();
        setTimeout(function () { splash.value = false; }, 2000);
        var hasUser = loadUser();
        Promise.all([loadTemporadas(), loadDisciplinas()])
          .catch(function (e) { console.warn(e); })
          .then(function () {
            if (!hasUser) showConfig.value = true;
            else loadLeagueData();
          });
      });

      return {
        t: t, lang: lang, splash: splash, showConfig: showConfig, loading: loading, error: error,
        email: email, favoritas: favoritas, activeLeagueIdx: activeLeagueIdx, activeLeague: activeLeague,
        favoriteTeam: favoriteTeam, favoriteTeamEscudo: favoriteTeamEscudo, useFavoriteWallpaper: useFavoriteWallpaper,
        favoriteWallpaperUrl: favoriteWallpaperUrl,
        saveFavoriteTeam: saveFavoriteTeam, toggleFavoriteWallpaper: toggleFavoriteWallpaper, isFavoriteTeam: isFavoriteTeam,
        leagueTitle: leagueTitle, temporadas: temporadas, disciplinas: disciplinas, competicions: competicions,
        grupos: grupos, selTemporada: selTemporada, selDisciplina: selDisciplina, selCompeticio: selCompeticio,
        selGrupo: selGrupo, addFavorite: addFavorite, exitConfig: exitConfig,
        requestRemove: requestRemove, cancelRemove: cancelRemove, confirmRemove: confirmRemove,
        confirmDeleteIdx: confirmDeleteIdx,
        startEditAlias: startEditAlias, saveAlias: saveAlias, cancelAlias: cancelAlias,
        aliasEditIdx: aliasEditIdx, aliasDraft: aliasDraft, leagueLabel: leagueLabel, zoneClass: zoneClass,
        colorMode: colorMode, colorModes: COLOR_MODES, setColorMode: setColorMode, themeId: themeId, themes: themes, setTheme: setTheme, layoutId: layoutId, layouts: layouts, setLayout: setLayout,
        visitCount: visitCount,
        styleId: styleId, styles: styles, setStyle: setStyle,
        activeTab: activeTab, standings: standings, jornadas: jornadas, selectedJornada: selectedJornada,
        currentMatches: currentMatches, calendarGroups: calendarGroups, formatDayHeader: formatDayHeader, selectLeague: selectLeague, formatDate: formatDate, isPlayed: isPlayed,
        escudoUrl: escudoUrl, teamForm: teamForm, teamFormFull: teamFormFull,
        modalType: modalType, modalLoading: modalLoading, modalData: modalData,
        closeModal: closeModal, openActa: openActa, openTeam: openTeam, openField: openField,
        openForm: openForm, resultLabel: resultLabel, wdlLetter: wdlLetter,
        openSettings: function () { showConfig.value = true; error.value = null; }
      };
    }
  }).mount("#app");
})();