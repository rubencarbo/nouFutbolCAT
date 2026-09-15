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
  var VISITS_KEY = "newfutbolcat_visits"; // contador de visitas totales a la web
  var ACTIVITY_KEY = "newfutbolcat_activity"; // registro de actividad: visitas por día y pestañas vistas en cada visita
  var ONBOARDED_KEY = "newfutbolcat_onboarded"; // si ya se mostró el modal de bienvenida alguna vez
  var FCF_BASE = "https://www.fcf.cat/api/competition";
  var FCF_ACTA = "https://www.fcf.cat/api/acta/";
  var ESCUDO_BASE = "https://files.fcf.cat/escudos/clubes/escudos/";

  var ALLOWED_SEASONS = { "21": true, "22": true }; // 2025-26, 2026-27
  var DISC_ORDER = ["19308237", "19308233", "19308235", "19308236"]; // Femení, 11, 7, Sala
  var COMP_EXCLUDE = /\b(COPA|PROMOCI[OÓ]|TORNEIG|CAMPIONAT|MEMORIAL)\b/i;
  var FEMENI_DISC_ID = "19308237";
  // Competiciones que no queremos listar al seguir fútbol femení (comparado
  // sobre el nombre ya normalizado: minúsculas y sin acentos).
  var FEMENI_COMP_EXCLUDE = /futbol\s*platja|fase\s*final\s*fp|segona\s*fase|femen[ií]\s*7\s*tarragona/;
  // En 11 / 7 / Sala, las competiciones de categoría "Ascens" se agrupan al
  // final del selector en vez de mezclarse con el resto.
  var ASCENS_MATCH = /ascens/;

  var CORS_PROXIES = [
    function (url) { return "https://proxy.cors.sh/" + url; },
    function (url) { return "https://api.allorigins.win/raw?url=" + encodeURIComponent(url); },
    function (url) { return url; }
  ];

  /** 4 temas de acento, cada uno independiente del modo día/tarde/noche (ese modo
   *  se controla aparte, con "mode"). Colores calmados y con la
   *  saturación suficiente para que el texto blanco de los botones siempre
   *  contraste bien; el resto de la paleta de cada tema se deriva de "accent"
   *  en estilos.css mediante color-mix(), así que solo hace falta un color
   *  por tema para que todo salga armonioso. */
  var THEMES = [
    { id: "esmeralda", label: "Esmeralda", accent: "#3F7D5C" },
    { id: "indigo", label: "Índigo", accent: "#5B5FA8" },
    { id: "terracota", label: "Terracota", accent: "#A8563C" },
    { id: "petroleo", label: "Petróleo", accent: "#0E8F8F" },
    { id: "vino", label: "Vino", accent: "#8B3552" },
    { id: "rosa", label: "Oro Rosa", accent: "#C77B85" }
  ];

  /** Tipografías disponibles (independientes del tema de color) y escalas de
   *  tamaño de letra. Todo el CSS usa var(--font-family)/var(--font-scale),
   *  así que cambiar cualquiera de las dos se aplica a toda la app al vuelo. */
  var FONT_FAMILIES = [
    { id: "inter", label: "Inter", stack: '"Inter", system-ui, -apple-system, sans-serif' },
    { id: "poppins", label: "Poppins", stack: '"Poppins", system-ui, -apple-system, sans-serif' },
    { id: "manrope", label: "Manrope", stack: '"Manrope", system-ui, -apple-system, sans-serif' },
    { id: "sora", label: "Sora", stack: '"Sora", system-ui, -apple-system, sans-serif' },
    { id: "dmsans", label: "DM Sans", stack: '"DM Sans", system-ui, -apple-system, sans-serif' },
    { id: "outfit", label: "Outfit", stack: '"Outfit", system-ui, -apple-system, sans-serif' },
    { id: "jakarta", label: "Plus Jakarta Sans", stack: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif' },
    { id: "spacegrotesk", label: "Space Grotesk", stack: '"Space Grotesk", system-ui, -apple-system, sans-serif' },
    { id: "urbanist", label: "Urbanist", stack: '"Urbanist", system-ui, -apple-system, sans-serif' },
    { id: "worksans", label: "Work Sans", stack: '"Work Sans", system-ui, -apple-system, sans-serif' }
  ];
  var FONT_SIZES = [
    { id: "s", label: "S", scale: 0.92 },
    { id: "m", label: "M", scale: 1 },
    { id: "l", label: "L", scale: 1.08 },
    { id: "xl", label: "XL", scale: 1.16 }
  ];

  var i18n = {
    es: {
      appName: "NouFutbolCAT", loading: "Cargando…", config: "Ajustes",
      email: "Tu email", emailPlaceholder: "ejemplo@email.com",
      close: "Cerrar", exit: "Salir", addLeague: "Añadir liga", remove: "Eliminar",
      favorites: "Ligas que sigues", maxFavorites: "Máximo 5 ligas",
      noFavorites: "Aún no tienes ligas. Añade al menos una.",
      season: "Temporada", discipline: "Disciplina", competition: "Competición", group: "Grupo",
      select: "Selecciona…", language: "Idioma", theme: "Tema",
      appearanceMode: "Aspecto", modeDay: "Día", modeEvening: "Tarde", modeNight: "Noche",
      modeDayHint: "Interfaz clara", modeEveningHint: "Tono intermedio, suave y agradable", modeNightHint: "Interfaz oscura",
      fontFamily: "Tipografía", fontSize: "Tamaño de letra",
      navStyle: "Barra de navegación", navStylePill: "Píldora", navStyleNotch: "Recorte",
      navStyleHint: "Elige cómo se ve la barra inferior", switchLeague: "Cambiar de liga", clearField: "Borrar",
      personalization: "Personalización",
      groupColor: "Color", groupFont: "Letra", groupNav: "Navegación", groupMode: "Modo",
      dataSection: "Datos",
      fabStyle: "Botón central", fabStyleHint: "Solo visible con la barra en modo Recorte",
      fabStyleGlass: "Cristal esmerilado", fabStyleWater: "Agua en movimiento", fabStyleTint: "Desenfoque con tinte",
      tagStyle: "Identificador de liga", tagStyleHint: "Cómo distinguir cada liga que sigues, además del color",
      tagStyleLetters: "Letras", tagStyleNumbers: "Números", tagStyleSymbols: "Símbolos",
      favTeam: "Equipo favorito", favTeamPlaceholder: "Ej: Ribes, C.D.",
      favTeamHint: "Lo resaltaremos en la clasificación y los resultados",
      favWallpaper: "Fondo de pantalla con su escudo", favWallpaperHint: "Se usará el escudo de tu equipo favorito",
      favWallpaperNoEscudo: "Activado, pero de momento no hemos encontrado el escudo de este equipo",
      favTeamModalTitle: "¡Liga añadida!", favTeamModalHint: "Marca tu equipo favorito para destacarlo en toda la app", done: "Listo",
      wallpaperOpacity: "Transparencia del escudo",
      standings: "Clasificación", results: "Resultados", scorers: "Goleadores", calendar: "Calendario",
      pos: "Pos", team: "Equipo", played: "PJ", won: "PG", drawn: "PE", lost: "PP",
      gf: "GF", ga: "GC", gd: "DG", pts: "Pts", matchday: "Jornada",
      noData: "Sin datos disponibles", noMatches: "No hay partidos en esta jornada",
      noScorers: "Aún no tenemos datos de goleadores conectados para esta competición",
      settingsHint: "Email, apariencia y hasta 5 ligas favoritas",
      splashTagline: "Resultados y estadísticas en directo", openSettings: "Ajustes",
      required: "Completa temporada, disciplina, competición y grupo",
      invalidEmail: "Email no válido", alreadyAdded: "Esta liga ya está en favoritos", vs: "vs",
      acta: "Acta del partido", teamSheet: "Ficha del equipo", fieldInfo: "Campo de juego",
      form: "Forma", last5: "Últimos 5", clickResultHint: "Toca para ver el acta",
      goals: "Goles", cards: "Tarjetas",
      referees: "Árbitros", openMaps: "Abrir en mapas", notAvailable: "No disponible",
      mapNotAvailable: "No tenemos la ubicación exacta de este campo",
      home: "Local", away: "Visitante", noEvents: "Sin eventos registrados", venue: "Campo",
      points: "Puntos", formDetail: "Últimos resultados", clickResult: "Toca un resultado para ver el acta",
      confirmDelete: "¿Eliminar esta liga?", confirmDeleteHint: "Se quitará de tus favoritas.",
      cancel: "Cancelar", editAlias: "Editar alias", aliasPlaceholder: "Ej: Liga Hector Cubelles",
      saveAlias: "Guardar alias", skip: "Omitir",
      aliasModalTitle: "¡Liga añadida!", aliasModalHint: "Ponle un nombre corto para reconocerla fácilmente (opcional)",
      username: "Nombre de usuario", usernameHint: "Así te verán en comentarios y quinielas",
      save: "Guardar", editName: "Editar", followedCount: "activas",
      champions: "Champions", europa: "Europa", relegation: "Descenso",
      yourTeam: "Tu equipo", matchOfYourTeam: "Partido de tu equipo", final: "FINAL", scheduled: "Programado",
      restOfMatches: "Resto de partidos",
      welcomeTitle: "¡Bienvenido a nouFutbolCAT!", welcomeSubtitle: "Antes de empezar",
      welcomeBody: "Si quieres, escribe tu nombre y email para personalizar la app — es totalmente opcional. Después añade al menos una liga para seguir sus resultados; una vez añadida, podrás marcar tu equipo favorito y poner su escudo como fondo de pantalla.",
      welcomeNamePlaceholder: "Tu nombre (opcional)", welcomeStart: "Empezar",
      forceReload: "Actualizar datos de la FCF", forceReloadHint: "Vuelve a consultar la web de la FCF por si los datos han cambiado"
    },
    cat: {
      appName: "NouFutbolCAT", loading: "Carregant…", config: "Ajustos",
      email: "El teu email", emailPlaceholder: "exemple@email.com",
      close: "Tancar", exit: "Sortir", addLeague: "Afegir lliga", remove: "Eliminar",
      favorites: "Lligues que segueixes", maxFavorites: "Màxim 5 lligues",
      noFavorites: "Encara no tens lligues. Afegeix-ne almenys una.",
      season: "Temporada", discipline: "Disciplina", competition: "Competició", group: "Grup",
      select: "Selecciona…", language: "Idioma", theme: "Tema",
      appearanceMode: "Aspecte", modeDay: "Dia", modeEvening: "Tarda", modeNight: "Nit",
      modeDayHint: "Interfície clara", modeEveningHint: "To intermedi, suau i agradable", modeNightHint: "Interfície fosca",
      fontFamily: "Tipografia", fontSize: "Mida de lletra",
      navStyle: "Barra de navegació", navStylePill: "Píndola", navStyleNotch: "Retall",
      navStyleHint: "Tria com es veu la barra inferior", switchLeague: "Canviar de lliga", clearField: "Esborrar",
      personalization: "Personalització",
      groupColor: "Color", groupFont: "Lletra", groupNav: "Navegació", groupMode: "Mode",
      dataSection: "Dades",
      fabStyle: "Botó central", fabStyleHint: "Només visible amb la barra en mode Retall",
      fabStyleGlass: "Vidre esmerilat", fabStyleWater: "Aigua en moviment", fabStyleTint: "Desenfocament amb tint",
      tagStyle: "Identificador de lliga", tagStyleHint: "Com distingir cada lliga que segueixes, a més del color",
      tagStyleLetters: "Lletres", tagStyleNumbers: "Números", tagStyleSymbols: "Símbols",
      favTeam: "Equip preferit", favTeamPlaceholder: "Ex: Ribes, C.D.",
      favTeamHint: "El destacarem a la classificació i als resultats",
      favWallpaper: "Fons de pantalla amb el seu escut", favWallpaperHint: "S'utilitzarà l'escut del teu equip preferit",
      favWallpaperNoEscudo: "Activat, però de moment no hem trobat l'escut d'aquest equip",
      favTeamModalTitle: "Lliga afegida!", favTeamModalHint: "Marca el teu equip preferit per destacar-lo a tota l'app", done: "Fet",
      wallpaperOpacity: "Transparència de l'escut",
      standings: "Classificació", results: "Resultats", scorers: "Golejadors", calendar: "Calendari",
      pos: "Pos", team: "Equip", played: "PJ", won: "PG", drawn: "PE", lost: "PP",
      gf: "GF", ga: "GC", gd: "DG", pts: "Pts", matchday: "Jornada",
      noData: "Sense dades disponibles", noMatches: "No hi ha partits en aquesta jornada",
      noScorers: "Encara no tenim dades de golejadors connectades per a aquesta competició",
      settingsHint: "Email, aparença i fins a 5 lligues preferides",
      splashTagline: "Resultats i estadístiques en directe", openSettings: "Ajustos",
      required: "Completa temporada, disciplina, competició i grup",
      invalidEmail: "Email no vàlid", alreadyAdded: "Aquesta lliga ja és a preferits", vs: "vs",
      acta: "Acta del partit", teamSheet: "Fitxa de l'equip", fieldInfo: "Camp de joc",
      form: "Forma", last5: "Últims 5", clickResultHint: "Toca per veure l'acta",
      goals: "Gols", cards: "Targetes",
      referees: "Àrbitres", openMaps: "Obrir als mapes", notAvailable: "No disponible",
      mapNotAvailable: "No tenim la ubicació exacta d'aquest camp",
      home: "Local", away: "Visitant", noEvents: "Sense esdeveniments registrats", venue: "Camp",
      points: "Punts", formDetail: "Últims resultats", clickResult: "Toca un resultat per veure l'acta",
      confirmDelete: "Eliminar aquesta lliga?", confirmDeleteHint: "Es traurà de les teves preferides.",
      cancel: "Cancel·lar", editAlias: "Editar àlies", aliasPlaceholder: "Ex: Lliga Hector Cubelles",
      saveAlias: "Desar àlies", skip: "Ometre",
      aliasModalTitle: "Lliga afegida!", aliasModalHint: "Posa-li un nom curt per reconèixer-la fàcilment (opcional)",
      username: "Nom d'usuari", usernameHint: "Així et veuran en comentaris i travesses",
      save: "Desar", editName: "Editar", followedCount: "actives",
      champions: "Champions", europa: "Europa", relegation: "Descens",
      yourTeam: "El teu equip", matchOfYourTeam: "Partit del teu equip", final: "FINAL", scheduled: "Programat",
      restOfMatches: "Resta de partits",
      welcomeTitle: "Benvingut a nouFutbolCAT!", welcomeSubtitle: "Abans de començar",
      welcomeBody: "Si vols, escriu el teu nom i email per personalitzar l'app — és totalment opcional. Després afegeix almenys una lliga per seguir els seus resultats; un cop afegida, podràs marcar el teu equip preferit i posar el seu escut com a fons de pantalla.",
      welcomeNamePlaceholder: "El teu nom (opcional)", welcomeStart: "Començar",
      forceReload: "Actualitzar dades de la FCF", forceReloadHint: "Torna a consultar la web de la FCF per si les dades han canviat"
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
        table[id] = { id: id, name: name, escudo: escudo || "", pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 };
      } else if (!table[id].escudo && escudo) {
        table[id].escudo = escudo; // el primer partido registrado puede no traer escudo aunque otro sí lo tenga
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

  /** Aplica el tema (acento) y el modo (día/tarde/noche) a <html>. Son dos ejes
   *  independientes: cualquiera de los 4 temas puede ir en día, tarde o noche. */
  function applyTheme(themeId, mode) {
    var theme = THEMES[0];
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].id === themeId) { theme = THEMES[i]; break; }
    }
    var root = document.documentElement;
    root.setAttribute("data-theme", theme.id);
    root.setAttribute("data-mode", mode);
    // --accent ya no se fuerza aquí: cada combinación tema+modo define su
    // propio --accent en estilos.css (algunos temas usan un acento distinto
    // en Tarde), así que se deja que la cascada CSS lo resuelva.
  }

  var createApp = Vue.createApp, ref = Vue.ref, computed = Vue.computed, watch = Vue.watch, onMounted = Vue.onMounted;

  createApp({
    setup: function () {
      var lang = ref(localStorage.getItem("newfutbolcat_lang") || "cat");
      var t = computed(function () { return i18n[lang.value] || i18n.cat; });
      function setLang(l) {
        lang.value = l;
        localStorage.setItem("newfutbolcat_lang", l);
      }
      var splash = ref(true);
      var loading = ref(false);
      var error = ref(null);
      var email = ref("");
      var userName = ref("");
      var avatarUrl = ref(""); // foto de perfil elegida por el usuario (data URL), opcional
      var favoritas = ref([]);
      var favoriteTeam = ref(""); // nombre del equipo favorito, escrito por el usuario
      var favoriteTeamEscudo = ref(""); // escudo detectado automáticamente al encontrar ese equipo en alguna liga cargada
      var favTeamSearchOpen = ref(null); // null | "settings" | "modal" — qué input tiene el desplegable de sugerencias abierto
      var teamDirectory = ref([]); // [{name, escudo}] de todos los equipos de las ligas que el usuario sigue, para el autocompletado
      var useFavoriteWallpaper = ref(false); // fondo de pantalla con el escudo del equipo favorito
      var wallpaperOpacity = ref(18); // 0-100, nivel de transparencia del escudo de fondo, a gusto del usuario
      var activeLeagueIdx = ref(0);
      var leagueMenuOpen = ref(false);
      var themeMenuOpen = ref(false);
      var leaguesAccordionOpen = ref(true);
      var addLeagueOpen = ref(false); // ahora controla el modal de "Añadir liga", no un acordeón
      var addLeagueFieldOpen = ref(null); // "season" | "discipline" | "competition" | "group" | null
      var themesOpen = ref(false);
      var themeId = ref("esmeralda");
      var mode = ref("night"); // "day" | "evening" | "night" — independiente del tema (acento)
      var fontFamilyId = ref("inter");
      var fontSizeId = ref("m");
      var navStyle = ref("pill"); // "pill" | "notch" — estilo de la barra de navegación inferior
      var fabStyle = ref("water"); // "glass" | "water" | "tint" — efecto del botón circular central (solo con navStyle "notch")
      var tagStyle = ref("letters"); // "letters" | "numbers" | "symbols" — identificador visual de cada liga seguida
      var fontFamilyMenuOpen = ref(false);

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
      var hasZoneData = computed(function () {
        return standings.value.some(function (row) { return !!row.zona; });
      });
      var scorers = ref([]);
      var scorersLoading = ref(false);
      var selectedJornada = ref("1");
      var selectedCalJornada = ref("1"); // jornada mostrada en Calendario, independiente de Resultados

      var modalType = ref(null);
      var modalLoading = ref(false);
      var modalData = ref(null);
      var confirmDeleteIdx = ref(null);
      var aliasEditIdx = ref(null);
      var aliasDraft = ref("");
      var nameModalOpen = ref(false);
      var nameDraft = ref("");
      var emailDraft = ref("");
      var favTeamModalOpen = ref(false); // se abre al añadir la primera liga favorita
      var aliasModalOpen = ref(false); // se abre justo tras añadir cualquier liga, para ofrecer un alias
      var aliasModalDraft = ref("");
      var aliasModalIdx = ref(null);
      var aliasModalThenFavTeam = false; // no reactivo: solo memoriza si hay que encadenar el modal de equipo favorito
      var welcomeModalOpen = ref(false); // se abre una única vez, la primera vez que se usa la app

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
      /** Los escudos de la FCF vienen en resoluciones muy distintas: cuanto
       *  más pequeño el original, más hay que difuminarlo para disimular la
       *  pixelación al mostrarlo grande de fondo; uno ya grande casi no
       *  necesita desenfoque. Se mide la imagen real y se recalcula el
       *  desenfoque en función de cuánto se está ampliando. */
      var wallpaperBlurPx = ref(9);
      function updateWallpaperBlur() {
        var url = favoriteWallpaperUrl.value;
        if (!url) return;
        var img = new Image();
        img.onload = function () {
          var natural = Math.min(img.naturalWidth || 0, img.naturalHeight || 0);
          if (!natural) { wallpaperBlurPx.value = 9; return; }
          var displaySize = Math.min(window.innerWidth * 0.88, 480);
          var upscale = displaySize / natural;
          var blur = Math.max(0, Math.min(15, (upscale - 1) * 2.25));
          wallpaperBlurPx.value = Math.round(blur * 10) / 10;
        };
        img.onerror = function () { wallpaperBlurPx.value = 9; };
        img.src = url;
      }
      watch(favoriteWallpaperUrl, updateWallpaperBlur, { immediate: true });
      var currentMatches = computed(function () {
        return partidos.value[selectedJornada.value] || [];
      });
      var userInitials = computed(function () {
        var src = (userName.value || email.value || "?").trim();
        if (!src) return "?";
        var parts = src.split(/\s+/).filter(Boolean);
        if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
        return src.slice(0, 2).toUpperCase();
      });

      /** Calendario: partidos de la jornada seleccionada (selectedCalJornada),
       *  agrupados por día. */
      var calendarGroups = computed(function () {
        var all = (partidos.value[selectedCalJornada.value] || []).slice();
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
            weekday: "long", day: "numeric", month: "short"
          });
        } catch (e) { return dayKey; }
      }

      var themes = THEMES;

      var visitCount = ref(0);
      var todayVisitCount = ref(0);
      var weekVisitCount = ref(0);
      var currentVisitTabs = ref([]); // pestañas distintas vistas en la visita actual

      function todayKey() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      }
      function loadActivity() {
        try {
          var raw = localStorage.getItem(ACTIVITY_KEY);
          if (raw) {
            var a = JSON.parse(raw);
            return { daily: a.daily || {}, visits: a.visits || [] };
          }
        } catch (e) {}
        return { daily: {}, visits: [] };
      }
      function saveActivity(data) {
        localStorage.setItem(ACTIVITY_KEY, JSON.stringify(data));
      }
      function computeWeekCount(daily) {
        var now = new Date();
        var offset = (now.getDay() + 6) % 7; // lunes = 0
        var monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
        var sum = 0;
        Object.keys(daily).forEach(function (k) {
          var parts = k.split("-");
          var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
          if (d >= monday) sum += daily[k];
        });
        return sum;
      }
      /** Registro de actividad: visitas totales, visitas por día/semana y
       *  pestañas distintas vistas en cada visita. Se incrementa una vez por
       *  carga de la página (onMounted) y se persiste en localStorage, listo
       *  para una futura zona de administración. */
      function trackVisit() {
        var total = (parseInt(localStorage.getItem(VISITS_KEY), 10) || 0) + 1;
        localStorage.setItem(VISITS_KEY, String(total));
        visitCount.value = total;

        var data = loadActivity();
        var key = todayKey();
        data.daily[key] = (data.daily[key] || 0) + 1;
        var days = Object.keys(data.daily).sort();
        while (days.length > 60) delete data.daily[days.shift()]; // conserva ~60 días
        data.visits.push({ date: key, ts: Date.now(), tabs: [] });
        if (data.visits.length > 200) data.visits.splice(0, data.visits.length - 200); // conserva las últimas 200 visitas
        saveActivity(data);

        todayVisitCount.value = data.daily[key];
        weekVisitCount.value = computeWeekCount(data.daily);
        currentVisitTabs.value = [];
        return total;
      }
      /** Anota una pestaña como vista en la visita actual (sin repetir). */
      function trackTabView(tabName) {
        if (!tabName || currentVisitTabs.value.indexOf(tabName) !== -1) return;
        currentVisitTabs.value.push(tabName);
        var data = loadActivity();
        var last = data.visits[data.visits.length - 1];
        if (last) {
          last.tabs = currentVisitTabs.value.slice();
          saveActivity(data);
        }
      }
      watch(activeTab, function (v) { trackTabView(v); });

      function loadPrefs() {
        try {
          var raw = localStorage.getItem(PREFS_KEY);
          if (raw) {
            var p = JSON.parse(raw);
            var validTheme = THEMES.some(function (th) { return th.id === p.themeId; });
            if (validTheme) themeId.value = p.themeId;
            var validModes = { day: true, evening: true, night: true };
            if (typeof p.mode === "string" && validModes[p.mode]) mode.value = p.mode;
            else if (typeof p.dark === "boolean") mode.value = p.dark ? "night" : "day"; // migración: interruptor claro/oscuro
            else if (typeof p.colorMode === "string") mode.value = p.colorMode === "light" ? "day" : "night"; // migración de una versión anterior
            if (typeof p.useFavoriteWallpaper === "boolean") useFavoriteWallpaper.value = p.useFavoriteWallpaper;
            if (typeof p.wallpaperOpacity === "number" && p.wallpaperOpacity >= 0 && p.wallpaperOpacity <= 100) wallpaperOpacity.value = p.wallpaperOpacity;
            if (FONT_FAMILIES.some(function (f) { return f.id === p.fontFamilyId; })) fontFamilyId.value = p.fontFamilyId;
            if (FONT_SIZES.some(function (s) { return s.id === p.fontSizeId; })) fontSizeId.value = p.fontSizeId;
            if (p.navStyle === "pill" || p.navStyle === "notch") navStyle.value = p.navStyle;
            if (p.fabStyle === "glass" || p.fabStyle === "water" || p.fabStyle === "tint") fabStyle.value = p.fabStyle;
            if (p.tagStyle === "letters" || p.tagStyle === "numbers" || p.tagStyle === "symbols") tagStyle.value = p.tagStyle;
          }
        } catch (e) {}
        applyTheme(themeId.value, mode.value);
        applyFontPrefs();
      }
      function savePrefs() {
        localStorage.setItem(PREFS_KEY, JSON.stringify({
          themeId: themeId.value,
          mode: mode.value,
          useFavoriteWallpaper: useFavoriteWallpaper.value,
          wallpaperOpacity: wallpaperOpacity.value,
          fontFamilyId: fontFamilyId.value,
          fontSizeId: fontSizeId.value,
          navStyle: navStyle.value,
          fabStyle: fabStyle.value,
          tagStyle: tagStyle.value
        }));
        applyTheme(themeId.value, mode.value);
        applyFontPrefs();
      }
      /** Cambia la tipografía de toda la app (independiente del tema/acento). */
      function applyFontPrefs() {
        var fam = FONT_FAMILIES.filter(function (f) { return f.id === fontFamilyId.value; })[0] || FONT_FAMILIES[0];
        var size = FONT_SIZES.filter(function (s) { return s.id === fontSizeId.value; })[0] || FONT_SIZES[1];
        document.documentElement.style.setProperty("--font-family", fam.stack);
        document.documentElement.style.setProperty("--font-scale", size.scale);
      }
      function setFontFamily(id) {
        fontFamilyId.value = id;
        fontFamilyMenuOpen.value = false;
        savePrefs();
      }
      function setFontSize(id) {
        fontSizeId.value = id;
        savePrefs();
      }
      function toggleFontFamilyMenu() { fontFamilyMenuOpen.value = !fontFamilyMenuOpen.value; }
      function setNavStyle(style) {
        navStyle.value = style;
        savePrefs();
      }
      function setFabStyle(style) {
        fabStyle.value = style;
        savePrefs();
      }
      var tagStyleMenuOpen = ref(false);
      function toggleTagStyleMenu() { tagStyleMenuOpen.value = !tagStyleMenuOpen.value; }
      function setTagStyle(style) {
        tagStyle.value = style;
        tagStyleMenuOpen.value = false;
        savePrefs();
      }
      /** Cambia el acento (tema). El modo claro/oscuro no se toca — son ejes
       *  independientes, como pidió el usuario. */
      function setTheme(id) {
        var th = null;
        for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) { th = THEMES[i]; break; }
        if (!th) return;
        themeId.value = id;
        themeMenuOpen.value = false;
        savePrefs();
      }
      function toggleThemeMenu() { themeMenuOpen.value = !themeMenuOpen.value; }
      function toggleLeaguesAccordion() { leaguesAccordionOpen.value = !leaguesAccordionOpen.value; }
      /** "Añadir liga" es un modal (no un acordeón): más claro que desplegar
       *  4 selects dentro de la propia lista de ajustes. */
      function openAddLeagueModal() {
        error.value = null;
        addLeagueFieldOpen.value = null;
        addLeagueOpen.value = true;
      }
      function closeAddLeagueModal() {
        addLeagueOpen.value = false;
        addLeagueFieldOpen.value = null;
      }
      function toggleAddLeagueField(field) {
        addLeagueFieldOpen.value = addLeagueFieldOpen.value === field ? null : field;
      }
      function toggleThemesSection() { themesOpen.value = !themesOpen.value; }
      /** Selector día/tarde/noche: no cambia el tema (acento) elegido, solo
       *  el modo — cualquiera de los 4 temas puede ir en día, tarde o noche. */
      function setMode(m) {
        if (m === mode.value) return;
        mode.value = m;
        savePrefs();
      }
      /** Atajo rápido en la cabecera: alterna solo entre día y noche (el modo
       *  Tarde sigue disponible en Ajustes, pero no forma parte de este
       *  interruptor de dos estados). */
      function toggleDayNight() {
        setMode(mode.value === "day" ? "night" : "day");
      }
      function toggleFavoriteWallpaper() {
        useFavoriteWallpaper.value = !useFavoriteWallpaper.value;
        savePrefs();
      }
      /** El slider llama a esto en cada movimiento (solo actualiza, para que se
       *  vea en directo) y a commitWallpaperOpacity al soltar (para persistir). */
      function setWallpaperOpacity(v) { wallpaperOpacity.value = Math.max(0, Math.min(100, Number(v) || 0)); }
      function commitWallpaperOpacity() { savePrefs(); }

      function loadUser() {
        try {
          var raw = localStorage.getItem(STORAGE_KEY);
          if (!raw) return false;
          var data = JSON.parse(raw);
          email.value = data.email || "";
          userName.value = data.userName || "";
          avatarUrl.value = data.avatarUrl || "";
          favoriteTeam.value = data.favoriteTeam || "";
          favoriteTeamEscudo.value = data.favoriteTeamEscudo || "";
          favoritas.value = (data.favoritas || []).map(function (f) {
            if (!f.alias) f.alias = "";
            return f;
          });
          return !!(data.favoritas && data.favoritas.length);
        } catch (e) { return false; }
      }
      function saveUser() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          email: email.value.trim(),
          userName: (userName.value || "").trim(),
          avatarUrl: avatarUrl.value || "",
          favoritas: favoritas.value,
          favoriteTeam: (favoriteTeam.value || "").trim(),
          favoriteTeamEscudo: favoriteTeamEscudo.value || ""
        }));
      }
      /** Foto de perfil: se recorta a un cuadrado centrado y se reduce a
       *  160x160 antes de guardarla, para que quepa cómoda en localStorage. */
      function triggerAvatarPicker() {
        var el = document.getElementById("avatarFileInput");
        if (el) el.click();
      }
      function onAvatarFileChange(e) {
        var file = e.target.files && e.target.files[0];
        e.target.value = ""; // permite volver a elegir el mismo archivo más adelante
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function (ev) {
          var img = new Image();
          img.onload = function () {
            var size = 160;
            var canvas = document.createElement("canvas");
            canvas.width = size; canvas.height = size;
            var ctx = canvas.getContext("2d");
            var side = Math.min(img.width, img.height);
            var sx = (img.width - side) / 2, sy = (img.height - side) / 2;
            ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
            avatarUrl.value = canvas.toDataURL("image/jpeg", 0.85);
            saveUser();
          };
          img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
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
            var list = (data || []).filter(function (c) {
              return !COMP_EXCLUDE.test(c.label || "");
            });
            if (selDisciplina.value === FEMENI_DISC_ID) {
              list = list.filter(function (c) {
                return !FEMENI_COMP_EXCLUDE.test(normalizeTeamName(c.label || ""));
              });
            } else {
              var normal = [], ascens = [];
              list.forEach(function (c) {
                (ASCENS_MATCH.test(normalizeTeamName(c.label || "")) ? ascens : normal).push(c);
              });
              list = normal.concat(ascens);
            }
            competicions.value = list;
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
        aliasModalThenFavTeam = favoritas.value.length === 1; // primera liga: tras el alias, ofrecemos el equipo favorito
        aliasModalIdx.value = favoritas.value.length - 1;
        aliasModalDraft.value = "";
        aliasModalOpen.value = true;
        saveUser();
        activeLeagueIdx.value = favoritas.value.length - 1;
        selGrupo.value = "";
        addLeagueOpen.value = false;
        activeTab.value = "standings";
        loadLeagueData();
      }
      /** Modal que se abre justo tras añadir una liga, para ofrecer ponerle
       *  un alias sin tener que entrar luego a editarla a mano. Si era la
       *  primera liga, al cerrarlo se encadena el modal del equipo favorito. */
      function closeAliasModal(save) {
        if (save && aliasModalIdx.value != null) {
          var f = favoritas.value[aliasModalIdx.value];
          if (f) { f.alias = (aliasModalDraft.value || "").trim().slice(0, 30); saveUser(); }
        }
        aliasModalOpen.value = false;
        if (aliasModalThenFavTeam) { aliasModalThenFavTeam = false; favTeamModalOpen.value = true; }
      }

      function requestRemove(idx) { confirmDeleteIdx.value = idx; }
      function cancelRemove() { confirmDeleteIdx.value = null; }
      function confirmRemove() {
        var idx = confirmDeleteIdx.value;
        confirmDeleteIdx.value = null;
        if (idx == null) return;
        var removedKey = favoritas.value[idx] && favoritas.value[idx].key;
        favoritas.value.splice(idx, 1);
        if (removedKey) { delete teamDirectoryLeagues[removedKey]; rebuildTeamDirectory(); }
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

      /** Modal de perfil: nombre de usuario + email juntos, abierto desde la
       *  cabecera de Ajustes (donde ya se muestran ambos datos). */
      function openNameModal() {
        nameDraft.value = userName.value || "";
        emailDraft.value = email.value || "";
        nameModalOpen.value = true;
      }
      function closeNameModal() { nameModalOpen.value = false; }
      function closeFavTeamModal() { favTeamModalOpen.value = false; }
      /** Cierra el modal de bienvenida: el nombre y el email son opcionales,
       *  así que se guardan tal cual (vacíos o no) y abrimos "Añadir liga"
       *  para guiar al usuario hacia el siguiente paso. */
      function closeWelcomeModal() {
        welcomeModalOpen.value = false;
        userName.value = (userName.value || "").trim().slice(0, 24);
        email.value = (email.value || "").trim();
        saveUser();
        addLeagueOpen.value = true;
      }
      function saveName() {
        var em = (emailDraft.value || "").trim();
        if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
          error.value = t.value.invalidEmail;
          return;
        }
        userName.value = (nameDraft.value || "").trim().slice(0, 24);
        email.value = em;
        nameModalOpen.value = false;
        saveUser();
      }

      function toggleLeagueMenu() { leagueMenuOpen.value = !leagueMenuOpen.value; }

      function updateFavoriteTeamEscudo() {
        if (!favoriteTeam.value || favoriteTeam.value.trim().length < 2) return;
        var found = null;
        for (var i = 0; i < standings.value.length; i++) {
          if (teamNameMatches(standings.value[i].name, favoriteTeam.value)) { found = standings.value[i].escudo || null; break; }
        }
        if (!found) {
          var keys = Object.keys(partidos.value || {});
          for (var k = 0; k < keys.length && !found; k++) {
            var arr = partidos.value[keys[k]] || [];
            for (var j = 0; j < arr.length && !found; j++) {
              var m = arr[j];
              if (teamNameMatches(m.NOMBRE_CASA, favoriteTeam.value) && m.ESCUDO_CASA) { found = m.ESCUDO_CASA; }
              else if (teamNameMatches(m.NOMBRE_FUERA, favoriteTeam.value) && m.ESCUDO_FUERA) { found = m.ESCUDO_FUERA; }
            }
          }
        }
        if (found && found !== favoriteTeamEscudo.value) {
          favoriteTeamEscudo.value = found;
          saveUser();
        }
      }
      /** Se reevalúa solo (sin depender de un @blur, poco fiable en móvil con
       *  el teclado en pantalla) cada vez que cambia el nombre escrito o
       *  llegan nuevos partidos de la liga activa. */
      watch([favoriteTeam, standings], updateFavoriteTeamEscudo);

      var teamDirectoryLeagues = {}; // caché interna: leagueKey -> [{name, escudo}], solo se rellena si la petición tuvo éxito
      var teamDirectoryPending = {}; // leagueKey -> true mientras su petición está en curso (evita pedirla dos veces a la vez)
      /** Reconstruye la lista plana y sin duplicados de equipos para el
       *  autocompletado, a partir de la caché de ligas ya indexadas. */
      function rebuildTeamDirectory() {
        var seen = {};
        var list = [];
        Object.keys(teamDirectoryLeagues).forEach(function (key) {
          (teamDirectoryLeagues[key] || []).forEach(function (tm) {
            var norm = normalizeTeamName(tm.name);
            if (!norm || seen[norm]) return;
            seen[norm] = true;
            list.push(tm);
          });
        });
        teamDirectory.value = list;
      }
      /** Indexa (en segundo plano) los equipos de todas las ligas que el
       *  usuario sigue, para poder sugerirlos mientras escribe su equipo
       *  favorito. La liga activa se aprovecha directamente de "standings"
       *  (ya cargada); el resto se piden una sola vez y quedan en caché.
       *  Si una petición falla (la web de la FCF puede fallar de forma
       *  intermitente) NO se guarda en caché, para que la próxima vez que
       *  se llame a esta función (al cambiar de liga, al enfocar el buscador,
       *  al forzar la recarga) se vuelva a intentar en vez de quedarse coja
       *  para siempre. */
      function loadTeamDirectory() {
        favoritas.value.forEach(function (league) {
          if (teamDirectoryLeagues[league.key] || teamDirectoryPending[league.key]) return;
          if (activeLeague.value && league.key === activeLeague.value.key && standings.value.length) {
            teamDirectoryLeagues[league.key] = standings.value.map(function (r) { return { name: r.name, escudo: r.escudo }; });
            rebuildTeamDirectory();
            return;
          }
          teamDirectoryPending[league.key] = true;
          fcfFetch("/partidos?grupId=" + league.grupId)
            .then(function (data) {
              teamDirectoryLeagues[league.key] = computeStandings(data || {}).map(function (r) { return { name: r.name, escudo: r.escudo }; });
              rebuildTeamDirectory();
            })
            .catch(function () { /* no se cachea: se reintentará en la próxima llamada */ })
            .then(function () { teamDirectoryPending[league.key] = false; });
        });
      }
      var teamSuggestions = computed(function () {
        var q = normalizeTeamName(favoriteTeam.value || "");
        if (q.length < 1) return [];
        var starts = [], contains = [];
        for (var i = 0; i < teamDirectory.value.length; i++) {
          var tm = teamDirectory.value[i];
          var idx = normalizeTeamName(tm.name).indexOf(q);
          if (idx === 0) starts.push(tm);
          else if (idx > 0) contains.push(tm);
        }
        return starts.concat(contains).slice(0, 6);
      });
      function selectTeamSuggestion(tm) {
        favoriteTeam.value = tm.name;
        favoriteTeamEscudo.value = tm.escudo || "";
        favTeamSearchOpen.value = null;
        saveUser();
      }
      function isFavoriteTeam(name) {
        return !!favoriteTeam.value && teamNameMatches(name, favoriteTeam.value);
      }
      function saveFavoriteTeam() {
        favoriteTeam.value = (favoriteTeam.value || "").trim();
        saveUser();
        updateFavoriteTeamEscudo();
        // Cierre con un pequeño retraso: en móvil el blur del input puede
        // llegar antes de que el click sobre una sugerencia termine de
        // registrarse: si cerráramos el desplegable al instante, esa
        // sugerencia desaparecería del DOM antes de poder seleccionarse.
        setTimeout(function () { favTeamSearchOpen.value = null; }, 250);
      }
      /** Botón "×" del buscador: limpia el nombre y el escudo detectado, y
       *  deja el campo listo para escribir uno nuevo sin perder el foco. */
      function clearFavoriteTeam(source) {
        favoriteTeam.value = "";
        favoriteTeamEscudo.value = "";
        favTeamSearchOpen.value = source;
        saveUser();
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
            selectedCalJornada.value = jornadas.value[0] || "1";
            updateFavoriteTeamEscudo();
            loadTeamDirectory();
          })
          .catch(function (e) { error.value = String((e && e.message) || e); })
          .then(function () { loading.value = false; });
        loadScorers();
      }
      /** Botón de Ajustes para forzar una nueva consulta a la web de la FCF,
       *  por si los datos mostrados se han quedado desactualizados. */
      function forceReloadLeague() {
        if (!activeLeague.value || loading.value) return;
        loadLeagueData();
      }
      /** Goleadores: independiente de "loading"/"error" (que son de partidos/
       *  clasificación) para que un fallo aquí no tape el resto de la app con
       *  el banner de error rojo — si falla, la pestaña simplemente queda vacía. */
      function loadScorers() {
        var league = activeLeague.value;
        if (!league) { scorers.value = []; return; }
        scorersLoading.value = true;
        fcfFetch("/goleadores?grupId=" + league.grupId + "&temporada=" + league.temporadaId)
          .then(function (data) { scorers.value = Array.isArray(data) ? data : []; })
          .catch(function () { scorers.value = []; })
          .then(function () { scorersLoading.value = false; });
      }
      /** Iniciales del jugador a partir de "APELLIDOS, Nombre" (formato de la
       *  API), para el avatar cuando no hay foto (la API no da fotos de
       *  jugador, solo escudo del equipo). */
      function scorerInitials(name) {
        var parts = (name || "").split(",");
        var surname = (parts[0] || "").trim();
        var given = (parts[1] || "").trim();
        var a = surname.charAt(0), b = given.charAt(0);
        return ((a + b) || surname.slice(0, 2) || "?").toUpperCase();
      }
      function selectLeague(idx) {
        activeLeagueIdx.value = Number(idx);
        leagueMenuOpen.value = false;
        activeTab.value = "standings";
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
      function formatTime(str) {
        if (!str) return "—";
        var d = new Date(String(str).replace(" ", "T"));
        if (isNaN(d.getTime())) return "—";
        try {
          return d.toLocaleTimeString(lang.value === "cat" ? "ca-ES" : "es-ES", { hour: "2-digit", minute: "2-digit" });
        } catch (e) { return "—"; }
      }
      function isPlayed(m) {
        return m.CERRADA === "1" || m.ESTADO === "1" || m.ESTADO === "2" ||
          (parseInt(m.GOLES_CASA, 10) || 0) + (parseInt(m.GOLES_FUERA, 10) || 0) > 0;
      }
      function teamForm(teamId) {
        return formLast5(partidos.value, teamId).map(function (x) { return x.r; });
      }
      /** Las franjas de Champions/Europa/Descens solo deben pintarse cuando
       *  reflejan información real que venga de la FCF (ascens, descens, fase
       *  d'ascens/promoció...). Los partidos/jornadas que consultamos hoy no
       *  traen ese dato — la tabla se calcula aquí a partir de resultados, sin
       *  ninguna franja de posición asignada por la FCF — así que, mientras no
       *  tengamos ese campo real, no inventamos zonas por posición en la
       *  tabla. En cuanto identifiquemos el campo correcto en la respuesta de
       *  la FCF, esta función es el único sitio que hay que tocar. */
      function zoneClass(row) {
        if (!row || !row.zona) return "";
        if (row.zona === "ascens" || row.zona === "champions") return "zone-champions";
        if (row.zona === "promocio" || row.zona === "europa") return "zone-europa";
        if (row.zona === "descens") return "zone-relegation";
        return "";
      }
      function teamFormFull(teamId) { return formLast5(partidos.value, teamId); }
      function leagueLabel(f) {
        return f.alias || (f.competicioLabel + " · " + f.grupLabel);
      }
      /** Paleta fija de colores de identidad por liga: cada liga seguida recibe
       *  siempre el mismo color (calculado a partir de su "key", estable),
       *  independiente del tema activo — así se distinguen de un vistazo sin
       *  tener que leer un acrónimo. */
      var LEAGUE_COLORS = ["#E2564C", "#5B6EF5", "#D9A441", "#5DBE8A", "#C566E0", "#4FB8C9", "#E08A3C", "#8C9EFF"];
      function hashString(s) {
        var h = 0;
        for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
        return Math.abs(h);
      }
      function leagueColor(f) {
        if (!f) return LEAGUE_COLORS[0];
        return LEAGUE_COLORS[hashString(f.key || "") % LEAGUE_COLORS.length];
      }
      function leagueInitials(f) {
        if (!f || !f.competicioLabel) return "";
        return f.competicioLabel.split(" ").map(function (w) { return w[0]; }).join("").slice(0, 2).toUpperCase();
      }
      /** Identificador de liga: en vez de un acrónimo (poco intuitivo), el
       *  usuario elige entre letras (A, B, C…), números (1, 2, 3…) o símbolos
       *  al estilo mando de PlayStation — según el orden en que sigue cada liga. */
      function leagueTagLabel(i) {
        if (tagStyle.value === "numbers") return String(i + 1);
        return String.fromCharCode(65 + (i % 26));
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
      /** Mapa real (OpenStreetMap, sin API key) incrustado en el modal del
       *  campo de juego, cuando la FCF nos da coordenadas del partido. */
      var fieldMapEmbedUrl = computed(function () {
        if (!modalData.value || modalData.value.lat == null || modalData.value.lng == null) return null;
        var lat = modalData.value.lat, lng = modalData.value.lng;
        var dLng = 0.006, dLat = 0.0045; // ~600m de margen: buen nivel de detalle para un campo de fútbol
        var bbox = (lng - dLng) + "," + (lat - dLat) + "," + (lng + dLng) + "," + (lat + dLat);
        return "https://www.openstreetmap.org/export/embed.html?bbox=" + encodeURIComponent(bbox) + "&layer=mapnik&marker=" + lat + "%2C" + lng;
      });

      onMounted(function () {
        loadPrefs();
        trackVisit();
        trackTabView(activeTab.value);
        setTimeout(function () { splash.value = false; }, 2000);
        var hasUser = loadUser();
        if (!localStorage.getItem(ONBOARDED_KEY)) {
          localStorage.setItem(ONBOARDED_KEY, "1");
          welcomeModalOpen.value = true;
        }
        Promise.all([loadTemporadas(), loadDisciplinas()])
          .catch(function (e) { console.warn(e); })
          .then(function () {
            if (!hasUser) activeTab.value = "settings";
            else loadLeagueData();
          });
      });

      return {
        t: t, lang: lang, setLang: setLang, splash: splash, loading: loading, error: error,
        email: email, userName: userName, userInitials: userInitials, favoritas: favoritas, activeLeagueIdx: activeLeagueIdx, activeLeague: activeLeague,
        avatarUrl: avatarUrl, triggerAvatarPicker: triggerAvatarPicker, onAvatarFileChange: onAvatarFileChange,
        leagueMenuOpen: leagueMenuOpen, toggleLeagueMenu: toggleLeagueMenu,
        themeMenuOpen: themeMenuOpen, toggleThemeMenu: toggleThemeMenu,
        leaguesAccordionOpen: leaguesAccordionOpen, toggleLeaguesAccordion: toggleLeaguesAccordion,
        addLeagueOpen: addLeagueOpen, addLeagueFieldOpen: addLeagueFieldOpen,
        openAddLeagueModal: openAddLeagueModal, closeAddLeagueModal: closeAddLeagueModal, toggleAddLeagueField: toggleAddLeagueField,
        labelOf: labelOf,
        themesOpen: themesOpen, toggleThemesSection: toggleThemesSection,
        favoriteTeam: favoriteTeam, favoriteTeamEscudo: favoriteTeamEscudo, useFavoriteWallpaper: useFavoriteWallpaper,
        favTeamSearchOpen: favTeamSearchOpen, teamSuggestions: teamSuggestions, selectTeamSuggestion: selectTeamSuggestion, loadTeamDirectory: loadTeamDirectory,
        clearFavoriteTeam: clearFavoriteTeam,
        favoriteWallpaperUrl: favoriteWallpaperUrl, wallpaperBlurPx: wallpaperBlurPx,
        wallpaperOpacity: wallpaperOpacity, setWallpaperOpacity: setWallpaperOpacity, commitWallpaperOpacity: commitWallpaperOpacity,
        saveFavoriteTeam: saveFavoriteTeam, toggleFavoriteWallpaper: toggleFavoriteWallpaper, isFavoriteTeam: isFavoriteTeam,
        temporadas: temporadas, disciplinas: disciplinas, competicions: competicions,
        grupos: grupos, selTemporada: selTemporada, selDisciplina: selDisciplina, selCompeticio: selCompeticio,
        selGrupo: selGrupo, addFavorite: addFavorite,
        requestRemove: requestRemove, cancelRemove: cancelRemove, confirmRemove: confirmRemove,
        confirmDeleteIdx: confirmDeleteIdx,
        startEditAlias: startEditAlias, saveAlias: saveAlias, cancelAlias: cancelAlias,
        aliasEditIdx: aliasEditIdx, aliasDraft: aliasDraft, leagueLabel: leagueLabel, zoneClass: zoneClass,
        leagueColor: leagueColor, leagueInitials: leagueInitials,
        nameModalOpen: nameModalOpen, nameDraft: nameDraft, emailDraft: emailDraft, openNameModal: openNameModal, closeNameModal: closeNameModal, saveName: saveName,
        favTeamModalOpen: favTeamModalOpen, closeFavTeamModal: closeFavTeamModal,
        aliasModalOpen: aliasModalOpen, aliasModalDraft: aliasModalDraft, closeAliasModal: closeAliasModal,
        welcomeModalOpen: welcomeModalOpen, closeWelcomeModal: closeWelcomeModal,
        mode: mode, setMode: setMode, toggleDayNight: toggleDayNight, themeId: themeId, themes: themes, setTheme: setTheme,
        fontFamilyId: fontFamilyId, fontFamilies: FONT_FAMILIES, setFontFamily: setFontFamily,
        fontFamilyMenuOpen: fontFamilyMenuOpen, toggleFontFamilyMenu: toggleFontFamilyMenu,
        fontSizeId: fontSizeId, fontSizes: FONT_SIZES, setFontSize: setFontSize,
        navStyle: navStyle, setNavStyle: setNavStyle,
        fabStyle: fabStyle, setFabStyle: setFabStyle,
        tagStyle: tagStyle, setTagStyle: setTagStyle, tagStyleMenuOpen: tagStyleMenuOpen, toggleTagStyleMenu: toggleTagStyleMenu,
        leagueTagLabel: leagueTagLabel,
        visitCount: visitCount, todayVisitCount: todayVisitCount, weekVisitCount: weekVisitCount,
        forceReloadLeague: forceReloadLeague,
        activeTab: activeTab, standings: standings, hasZoneData: hasZoneData, jornadas: jornadas, selectedJornada: selectedJornada,
        scorers: scorers, scorersLoading: scorersLoading, scorerInitials: scorerInitials,
        selectedCalJornada: selectedCalJornada,
        currentMatches: currentMatches, calendarGroups: calendarGroups, formatDayHeader: formatDayHeader, selectLeague: selectLeague,
        formatDate: formatDate, formatTime: formatTime, isPlayed: isPlayed,
        escudoUrl: escudoUrl, teamForm: teamForm, teamFormFull: teamFormFull,
        modalType: modalType, modalLoading: modalLoading, modalData: modalData,
        closeModal: closeModal, openActa: openActa, openTeam: openTeam, openField: openField, fieldMapEmbedUrl: fieldMapEmbedUrl,
        openForm: openForm, resultLabel: resultLabel, wdlLetter: wdlLetter
      };
    }
  }).mount("#app");
})();
