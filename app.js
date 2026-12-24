/**
 * NouFutbolCAT — app.js
 */
(function () {
  "use strict";
  // Contador de versión SOLO para depurar el flujo "equips del club" (ver
  // resolveClubTeamToLeague): súbelo cada vez que se entregue un app.js
  // nuevo para esa función y compruébalo en la consola del navegador
  // (recarga forzada, Ctrl/Cmd+Shift+R) para confirmar que el deploy es
  // el que se acaba de subir y no una versión en caché.
  console.info("[nouFutbolCAT] app.js build: chain-compact-legible-v1");
  if (typeof Vue === "undefined") {
    document.body.innerHTML = "<p style='padding:2rem;font-family:sans-serif'>Error: Vue no cargado.</p>";
    return;
  }

  var STORAGE_KEY = "newfutbolcat_user";
  var PREFS_KEY = "newfutbolcat_prefs";
  var VISITS_KEY = "newfutbolcat_visits"; // contador de visitas totales a la web
  var ACTIVITY_KEY = "newfutbolcat_activity"; // registro de actividad: visitas por día y pestañas vistas en cada visita
  var ONBOARDED_KEY = "newfutbolcat_onboarded"; // si ya se mostró el modal de bienvenida alguna vez
  var STREAK_KEY = "newfutbolcat_streak"; // racha actual de días consecutivos con visita
  var UNLOCKS_KEY = "newfutbolcat_unlocks"; // ids de MILESTONES ya desbloqueados
  var INSTALL_DISMISS_KEY = "newfutbolcat_install_dismissed"; // el usuario cerró el banner de instalación o ya instaló
  var LEAGUE_LIMIT_REQUEST_KEY = "newfutbolcat_league_limit_request"; // {at, limitThen} — última vez que se pidió más ligas al admin, y cuál era el límite en ese momento (para saber si ya se lo ha subido)
  var COORDINATOR_KEY = "newfutbolcat_coordinator"; // "1" si este dispositivo entró alguna vez por un enlace de club del admin (entrenador/coordinador) — límite de ligas fijo en COORDINATOR_FAVORITAS_LIMIT, no el de visitas normal
  var COORDINATOR_FAVORITAS_LIMIT = 25;
  var INSTALL_BANNER_MIN_VISITS = 3; // no se ofrece en la primera visita — mejor conversión si ya hay interés real
  var PROFILE_PROMPT_KEY = "newfutbolcat_profile_prompt"; // {lastOfferedVisit: nº de visita en que se ofreció rellenar nombre/email por última vez}
  var PROFILE_PROMPT_MIN_VISITS = 8; // visitas mínimas de "uso regular" antes de ofrecer rellenar el perfil
  var PROFILE_PROMPT_COOLDOWN_VISITS = 10; // visitas que deben pasar tras cerrarlo sin rellenar antes de volver a ofrecerlo
  var ESCUDO_DISMISS_KEY = "newfutbolcat_escudo_dismiss"; // {equipoNormalizado: nº de visita en que se cerró "Ara no"}
  var ESCUDO_REPROMPT_VISITS = 5; // visitas que deben pasar tras un "Ara no" antes de volver a ofrecer el buscador
  var ESCUDO_WATCH_KEY = "newfutbolcat_escudo_watch"; // {leagueKey: true} — ligas con favorito sin escudo, pendientes de que el admin lo arregle
  var ESCUDO_BADGE_KEY = "newfutbolcat_escudo_badge_unseen"; // "1" mientras haya un aviso de escudo recién encontrado sin ver
  // Interruptor general del buscador de escudos (fcf.cat/ca/clubs): el
  // scraping de esa página aún no funciona de forma fiable en producción, así
  // que de momento se deja apagado — la app sigue funcionando con normalidad
  // (incluido leer cualquier escudo ya guardado a mano en
  // config/escudoOverrides), solo no se le ofrece al usuario el modal de
  // búsqueda. Cambiar a "true" en cuanto el buscador esté arreglado.
  var ESCUDO_SEARCH_FEATURE_ENABLED = false;

  /** ¿El navegador ya está corriendo como app instalada (standalone)? Sirve
   *  para ocultar todo lo relacionado con instalación sin más comprobación. */
  function isStandaloneDisplay() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  }
  /** iOS no dispara nunca "beforeinstallprompt" (ni Safari ni ningún otro
   *  navegador ahí, todos usan WebKit) — es la única forma de saber que hay
   *  que enseñar los pasos manuales en vez de un botón de instalación real.
   *  El iPad en iPadOS 13+ se anuncia como "MacIntel" con pantalla táctil,
   *  de ahí la segunda comprobación. */
  function isIOSDevice() {
    var ua = window.navigator.userAgent || window.navigator.vendor || "";
    var isIOSUA = /iPad|iPhone|iPod/.test(ua);
    var isIPadOS13 = window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1;
    return isIOSUA || isIPadOS13;
  }
  var FCF_BASE = "https://www.fcf.cat/api/competition";
  var FCF_ACTA = "https://www.fcf.cat/api/acta/";
  var ESCUDO_BASE = "https://files.fcf.cat/escudos/clubes/escudos/";

  /** Texturas de zona de la Classificació (config/standingsTexture, editor
   *  del panel de admin) — ver rowTexOverride() más abajo. "size" por
   *  defecto de cada textura si el admin activa una y aún no ha tocado el
   *  control de tamaño; para "floodlight" son grados (grosor del haz), para
   *  el resto son px (tamaño del dibujo en el CSS, ver estilos.css). */
  var STANDINGS_TEXTURE_IDS = ["stars", "halftone", "herringbone", "floodlight"];
  var TEXTURE_DEFAULT_SIZE = { stars: 150, halftone: 30, herringbone: 18, floodlight: 2.6 };

  /** Confeti del modal de aviso positivo (.alert-modal--success) y del de
   *  logro desbloqueado — 6 piezas repartidas en círculo alrededor del
   *  check, cada una con su color y su pequeño retraso (ver estilos.css,
   *  .confetti-piece). Función pura (sin estado reactivo), por eso vive
   *  fuera de setup() como el resto de helpers de este estilo. */
  var CONFETTI_COLORS = ["#3FA968", "#C6903F", "#5B6EF5", "#C75B52", "#3FA968", "#C6903F"];
  function confettiStyle(i) {
    var ang = (i / 6) * Math.PI * 2;
    return {
      "--cx": (Math.cos(ang) * 46) + "px",
      "--cy": (Math.sin(ang) * 46) + "px",
      "--cd": (0.32 + i * 0.02) + "s",
      background: CONFETTI_COLORS[i % CONFETTI_COLORS.length]
    };
  }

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

  /** 4 temas de acento, cada uno independiente del modo día/tarde/noche (ese modo
   *  se controla aparte, con "mode"). Colores calmados y con la
   *  saturación suficiente para que el texto blanco de los botones siempre
   *  contraste bien; el resto de la paleta de cada tema se deriva de "accent"
   *  en estilos.css mediante color-mix(), así que solo hace falta un color
   *  por tema para que todo salga armonioso. */
  /** Ordinales en català per a la posició a la card del favorit (config/
   *  favCardStyle) — 1r, 2n, 3r, 4t, 5è... En castellà no cal taula: "n" +
   *  "º" ja és una abreviatura habitual (4º) en aquest context. */
  var ORDINAL_CAT = ["1r", "2n", "3r", "4t", "5è", "6è", "7è", "8è", "9è", "10è", "11è", "12è", "13è", "14è", "15è", "16è", "17è", "18è", "19è", "20è"];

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

  /** Sistema de fidelización: catálogo de "logros" que se desbloquean por
   *  racha de SEMANAS consecutivas con visita o por visitas totales. Cada
   *  recompensa reutiliza una opción de personalización que YA existe (tema
   *  o fabStyle) — no hay assets nuevos que mantener.
   *  ¿Por qué semanas y no días? El fútbol se juega sobre todo en fin de
   *  semana (aunque algunas categorías de 7/Sala también entre semana), así
   *  que pedir una visita CADA día para no romper la racha no encaja con
   *  cómo se usa una app de resultados — se entra sobre todo cuando hay
   *  jornada. Una racha de "semanas seguidas con al menos una visita" premia
   *  la constancia real sin exigir entrar a diario. No se usan las fechas
   *  exactas de cada jornada (varían por competición y categoría, y un mismo
   *  usuario puede seguir varias ligas a la vez) — la semana natural es una
   *  aproximación uniforme que sirve para cualquier liga que se siga.
   *  Visible en la app pública solo a partir de la 5ª visita total (ver
   *  loyaltyUnlocked más abajo) — antes de eso no se muestra nada, para no
   *  saturar a alguien que todavía está conociendo la app.
   *  El admin puede desactivar un logro del catálogo desde config/milestones
   *  en Firestore (ver admin.html), pero la lista de logros en sí vive aquí,
   *  igual que THEMES/FONT_FAMILIES.
   *
   *  Repensado para que cada opción de personalización que existe tenga
   *  SIEMPRE un logro que la desbloquee — antes "Índigo"/"Terracota"
   *  (THEMES) y "Vidre esmerilat" (FAB_STYLE_LABEL.glass) no tenían ningún
   *  logro asociado y eran inalcanzables para cualquier usuario; y el logro
   *  de visits_10 premiaba "símbolos", que ya es el valor por defecto de
   *  fábrica (tagStyle = ref("symbols")), así que no premiaba nada de
   *  verdad. El identificador de liga (lletres/números/símbols) ha dejado
   *  de ser un logro — es un simple selector lliure a Ajustos (ver
   *  setTagStyle), no necesita "ganarse". Racha (ritme setmanal, 2 trams) es
   *  per al botó central — un retoc petit, ràpid d'aconseguir; visites
   *  (volum acumulat, 5 trams) és per als temes — el premi "gran",
   *  col·leccionable, amb Oro Rosa com a trofeu final igual que abans. */
  var MILESTONES = [
    { id: "streak_3", type: "streak", threshold: 3, kind: "fabStyle", value: "glass", icon: "🔥" },
    { id: "streak_8", type: "streak", threshold: 8, kind: "fabStyle", value: "tint", icon: "🔥" },
    { id: "visits_8", type: "visits", threshold: 8, kind: "theme", value: "indigo", icon: "⚽" },
    { id: "visits_18", type: "visits", threshold: 18, kind: "theme", value: "terracota", icon: "⚽" },
    { id: "visits_30", type: "visits", threshold: 30, kind: "theme", value: "petroleo", icon: "⚽" },
    { id: "visits_45", type: "visits", threshold: 45, kind: "theme", value: "vino", icon: "⚽" },
    { id: "visits_65", type: "visits", threshold: 65, kind: "theme", value: "rosa", icon: "🏆" }
  ];
  var LOYALTY_REVEAL_VISITS = 5; // a partir de esta visita se muestra la sección en Ajustes

  /** Cuántas ligas puede seguir un usuario a la vez, según su nº de visitas
   *  totales: empieza en 3 (suficiente para probar la app sin agobiar) y va
   *  subiendo con el uso real — no es un logro "aplicable" como los de
   *  MILESTONES (tema/tagStyle/fabStyle, uno activo a la vez): esto es un
   *  límite que sube solo y para siempre, no algo que el usuario elija. */
  var FAVORITAS_LIMIT_TIERS = [ { visits: 80, max: 10 }, { visits: 25, max: 5 }, { visits: 0, max: 3 } ]; // de mayor a menor umbral
  function favoritasLimitFor(visits) {
    for (var i = 0; i < FAVORITAS_LIMIT_TIERS.length; i++) {
      if (visits >= FAVORITAS_LIMIT_TIERS[i].visits) return FAVORITAS_LIMIT_TIERS[i].max;
    }
    return FAVORITAS_LIMIT_TIERS[FAVORITAS_LIMIT_TIERS.length - 1].max;
  }

  var i18n = {
    es: {
      appName: "NouFutbolCAT", loading: "Cargando…", config: "Ajustes",
      email: "Tu email", emailPlaceholder: "ejemplo@email.com",
      close: "Cerrar", exit: "Salir", addLeague: "Añadir liga", remove: "Eliminar",
      favorites: "Ligas que sigues", maxFavorites: "Has alcanzado tu máximo de {n} ligas por ahora — sigue visitando la app para desbloquear más.",
      noFavorites: "Aún no tienes ligas. Añade al menos una.",
      season: "Temporada", discipline: "Disciplina", competition: "Competición", group: "Grupo",
      select: "Selecciona…", language: "Idioma", theme: "Tema",
      appearanceMode: "Aspecto", modeDay: "Día", modeEvening: "Tarde", modeNight: "Noche",
      modeDayHint: "Interfaz clara", modeEveningHint: "Tono intermedio, suave y agradable", modeNightHint: "Interfaz oscura",
      fontFamily: "Tipografía", fontSize: "Tamaño de letra",
      leagueIdentifier: "Identificador de liga", tagStyleLetters: "Letras", tagStyleNumbers: "Números", tagStyleSymbols: "Símbolos",
      navStyle: "Barra de navegación", navStylePill: "Píldora", navStyleNotch: "Recorte",
      navStyleHint: "Elige cómo se ve la barra inferior", switchLeague: "Cambiar de liga", clearField: "Borrar",
      filterByTeam: "Filtrar por equipo", allTeams: "Todos los equipos", rank1: "1º", rank2: "2º", rank3: "3º",
      lineupEditorial: "Editorial", lineupSplit: "Columnas", lineupViewAs: "Ver alineaciones como",
      personalization: "Personalización",
      groupColor: "Color", groupFont: "Letra", groupNav: "Navegación", groupMode: "Modo",
      dataSection: "Datos",
      fabStyle: "Botón central", fabStyleHint: "Solo visible con la barra en modo Recorte",
      fabStyleGlass: "Cristal esmerilado", fabStyleWater: "Agua en movimiento", fabStyleTint: "Desenfoque con tinte",
      tagStyle: "Identificador de liga", tagStyleHint: "Cómo distinguir cada liga que sigues, además del color",
      tagStyleLetters: "Letras", tagStyleNumbers: "Números", tagStyleSymbols: "Símbolos",
      favTeam: "Equipo favorito", favTeamPlaceholder: "Ej: Ribes, C.D.",
      favTeamHint: "Se resaltará en la clasificación y los resultados de esta liga",
      favWallpaper: "Fondo de pantalla con su escudo", favWallpaperHint: "Se usa el escudo del favorito de la liga que tengas abierta (o el de la primera liga con favorito, si esa no tiene)",
      favWallpaperNoEscudo: "Activado, pero de momento no hemos encontrado ningún escudo que usar",
      wallpaperOpacity: "Transparencia del escudo",
      standings: "Clasificación", results: "Resultados", scorers: "Goleadores", calendar: "Calendario",
      pos: "Pos", team: "Equipo", played: "PJ", won: "PG", drawn: "PE", lost: "PP",
      gf: "GF", ga: "GC", gd: "DG", pts: "Pts", matchday: "Jornada",
      byeLabel: "Descansa", byeHeroMsg: "Tu equipo descansa esta jornada. ¡Nos vemos en la próxima!",
      noData: "Sin datos disponibles", noMatches: "No hay partidos en esta jornada",
      noDataTitle: "No se han podido cargar los datos", noDataHint: "Puede que la web de la FCF esté fallando en este momento. Prueba a actualizar.",
      noScorers: "Aún no tenemos datos de goleadores conectados para esta competición",
      settingsHint: "Email, apariencia y hasta 5 ligas favoritas",
      splashTagline: "Resultados y estadísticas en directo", openSettings: "Ajustes",
      required: "Completa temporada, disciplina, competición y grupo",
      invalidEmail: "Email no válido", alreadyAdded: "Esta liga ya está en favoritos", vs: "vs",
      shareLeague: "Comparte esta liga", shareLeagueText: "Te invito a seguir esta liga conmigo en NouFutbolCAT:",
      shareLinkCopied: "¡Enlace copiado! Ya lo puedes enviar.",
      shareLinkError: "No se ha podido generar el enlace. Inténtalo de nuevo en un momento.",
      acta: "Acta del partido", teamSheet: "Ficha del equipo", fieldInfo: "Campo de juego",
      form: "Forma", last5: "Últimos partidos", clickResultHint: "Toca para ver el acta",
      goals: "Goles", cards: "Tarjetas", timeline: "Cronología",
      lineups: "Alineaciones", substitutes: "Suplentes", captain: "Capitán", goalkeeper: "Portero",
      referees: "Árbitros", openMaps: "Abrir en mapas", notAvailable: "No disponible",
      mapNotAvailable: "No tenemos la ubicación exacta de este campo",
      home: "Local", away: "Visitante", venueHome: "Casa", venueAway: "Fuera", noEvents: "Sin eventos registrados", venue: "Campo",
      points: "Puntos", formDetail: "Últimos resultados", clickResult: "Toca un resultado para ver el acta",
      confirmDelete: "¿Eliminar esta liga?", confirmDeleteHint: "Se quitará de tus favoritas.",
      cancel: "Cancelar", editAlias: "Editar alias", aliasPlaceholder: "Ej: Liga Hector Cubelles",
      saveAlias: "Guardar alias", skip: "Omitir",
      aliasModalTitle: "¡Liga añadida!", aliasModalHint: "Ponle un nombre corto para reconocerla fácilmente (opcional)",
      username: "Nombre de usuario", usernameHint: "Así te verán en comentarios y quinielas",
      profilePromptIntro: "Llevas un tiempo usando la app — nos ayudaría mucho conocerte un poco mejor para seguir mejorándola. Es opcional.",
      save: "Guardar", editName: "Editar", followedCount: "activas",
      champions: "Champions", europa: "Europa", relegation: "Descenso",
      yourTeam: "Tu equipo", matchOfYourTeam: "Partido de tu equipo", final: "FINAL", scheduled: "Programado", live: "EN DIRECTO",
      myMatches: "Mis partidos", otherTeams: "Resto de equipos", upcomingMatches: "Próximos partidos", viewField: "Ver campo",
      suspended: "SUSPENDIDO", postponed: "APLAZADO", rescheduled: "Partido aplazado fuera de su orden",
      restOfMatches: "Resto de partidos", restOfScorers: "Resto de goleadores",
      welcomeTitle: "¡Bienvenido a nouFutbolCAT!", welcomeSubtitle: "Antes de empezar",
      welcomeBody: "Si quieres, escribe tu email — es opcional, y solo sirve para guardar tus ligas favoritas. Ahora añade al menos una liga para seguir sus resultados; una vez añadida, podrás marcar tu equipo favorito y poner su escudo como fondo de pantalla.",
      welcomeStart: "Empezar",
      forceReload: "Actualizar datos de la FCF", forceReloadShort: "Actualizar", forceReloadHint: "Vuelve a consultar la web de la FCF por si los datos han cambiado",
      installBannerTitle: "Instala la app", installBannerBody: "Es opcional, pero mejora especialmente la experiencia visual y de navegación: pantalla completa, sin la barra del navegador.",
      installBannerCta: "Instalar", installBannerDismiss: "Ahora no",
      installSettingsTitle: "Instala la app", installSettingsHint: "Acceso directo desde la pantalla de inicio, a pantalla completa",
      installSettingsHintIOS: "Te explicamos cómo añadirla a la pantalla de inicio en 3 pasos",
      iosModalTitle: "Instala la app en tu iPhone/iPad",
      iosModalNote: "Es opcional, pero mejora especialmente la experiencia visual y de navegación: pantalla completa, sin la barra del navegador.",
      iosStep1: "Toca el icono Compartir en la barra de Safari", iosStep2: "Desplázate y toca «Añadir a pantalla de inicio»",
      iosStep3: "Toca «Añadir» en la esquina superior derecha", iosModalClose: "Entendido",
      escudoMissingTitle: "Escudo no encontrado", escudoMissingBody: "La Federación Catalana no tiene el escudo de tu equipo preferido.",
      escudoMissingAsk: "¿Quieres buscarlo tú mismo?", escudoSearchNow: "Sí, buscar", escudoSearchLater: "Ahora no",
      escudoSearchResultsTitle: "Elige el escudo correcto", escudoSearchLoading: "Buscando…",
      escudoSearchEmpty: "No se ha encontrado ningún resultado para ese nombre.",
      escudoSearchErrorMsg: "No se ha podido completar la búsqueda. Vuelve a intentarlo más tarde.",
      escudoSearchClose: "Cerrar",
      contactAdmin: "Contactar con nosotros", contactAdminHint: "¿Algo no funciona bien, o tienes una sugerencia?",
      contactModalTitle: "Envíanos un mensaje", contactModalHint: "Lo leeremos y, si hace falta, te responderemos al email que tengas puesto en tu perfil.",
      contactPlaceholder: "Escribe aquí tu mensaje…", contactSend: "Enviar mensaje",
      contactSent: "¡Gracias! Hemos recibido tu mensaje.", contactError: "No se ha podido enviar. Inténtalo de nuevo en un momento.",
      restoredFromCloud: "¡Hemos recuperado tus ligas guardadas! Ya puedes seguir donde lo dejaste.",
      rewardUnlockedTitle: "¡Nuevo logro desbloqueado!", rewardBody: "Has desbloqueado {reward}. Puedes aplicarlo ahora o dejarlo para más tarde, desde Ajustes.",
      rewardApply: "Aplicar ahora", rewardLater: "Más tarde",
      contactEmpty: "Escribe algo antes de enviarlo",
      clubTeamsTitle: "Equipos del club", clubTeamsSubtitle: "Toca un equipo para seguirlo",
      clubTeamsLoading: "Cargando equipos…",
      clubTeamsResolvingLabel: "Comprobando qué equipos tienen liga en curso…",
      clubTeamsLoadError: "No se han podido cargar los equipos de este club.",
      clubTeamsEmpty: "Ningún equipo de este club tiene una liga en curso todavía.",
      clubTeamsInactiveNote: "{n} equipo de este club no tiene liga asignada todavía y no se muestra aquí.",
      clubTeamsInactiveNotePlural: "{n} equipos de este club no tienen liga asignada todavía y no se muestran aquí.",
      clubTeamAdded: "¡Añadida la liga de {team}! Puedes añadir {n} liga más.",
      clubTeamAddedPlural: "¡Añadida la liga de {team}! Puedes añadir {n} ligas más.",
      clubTeamAddedMax: "¡Añadida la liga de {team}! Ya tienes el máximo de {n} ligas.",
      clubTeamNotFound: "{team} no parece tener todavía ninguna liga asignada (sin partidos programados en esta temporada). Puede que la FCF aún no le haya generado el calendario — contacta con el club para más información, o inténtalo de nuevo más adelante.",
      clubTeamAlreadyAdded: "Ya sigues la liga de {team}.",
      addLeagueByLeague: "Por liga", addLeagueByClub: "Por club",
      clubSearchPlaceholder: "Nombre del club (ej. Cornellà)",
      clubSearchHint: "Escribe al menos 2 letras del nombre del club, luego elige uno de la lista y después el equipo que sigues.",
      clubSearchLoading: "Buscando clubes…",
      clubSearchError: "No se han podido buscar clubes. Inténtalo de nuevo en un momento.",
      clubSearchEmpty: "No hemos encontrado ningún club con ese nombre.",
      favoritasNextUnlock: "Desbloqueas hasta {n} ligas a las {v} visitas (llevas {c}).",
      requestMoreLeagues: "Pedir más ligas", requestMoreLeaguesSent: "Ya se lo hemos pedido a Ruben",
      requestMoreLeaguesHint: "Le llegará un mensaje pidiéndole que te suba el límite.",
      requestMoreLeaguesSentToast: "¡Enviado! Ruben verá tu petición.",
      requestMoreLeaguesText: "Hola Ruben, ¿me dejas añadir más ligas?? porfi porfi 🙏"
    },
    cat: {
      appName: "NouFutbolCAT", loading: "Carregant…", config: "Ajustos",
      email: "El teu email", emailPlaceholder: "exemple@email.com",
      close: "Tancar", exit: "Sortir", addLeague: "Afegir lliga", remove: "Eliminar",
      favorites: "Lligues que segueixes", maxFavorites: "Has arribat al teu màxim de {n} lligues per ara — segueix visitant l'app per desbloquejar-ne més.",
      noFavorites: "Encara no tens lligues. Afegeix-ne almenys una.",
      season: "Temporada", discipline: "Disciplina", competition: "Competició", group: "Grup",
      select: "Selecciona…", language: "Idioma", theme: "Tema",
      appearanceMode: "Aspecte", modeDay: "Dia", modeEvening: "Tarda", modeNight: "Nit",
      modeDayHint: "Interfície clara", modeEveningHint: "To intermedi, suau i agradable", modeNightHint: "Interfície fosca",
      fontFamily: "Tipografia", fontSize: "Mida de lletra",
      leagueIdentifier: "Identificador de lliga", tagStyleLetters: "Lletres", tagStyleNumbers: "Números", tagStyleSymbols: "Símbols",
      navStyle: "Barra de navegació", navStylePill: "Píndola", navStyleNotch: "Retall",
      navStyleHint: "Tria com es veu la barra inferior", switchLeague: "Canviar de lliga", clearField: "Esborrar",
      filterByTeam: "Filtrar per equip", allTeams: "Tots els equips", rank1: "1r", rank2: "2n", rank3: "3r",
      lineupEditorial: "Editorial", lineupSplit: "Columnes", lineupViewAs: "Veure alineacions com a",
      personalization: "Personalització",
      groupColor: "Color", groupFont: "Lletra", groupNav: "Navegació", groupMode: "Mode",
      dataSection: "Dades",
      fabStyle: "Botó central", fabStyleHint: "Només visible amb la barra en mode Retall",
      fabStyleGlass: "Vidre esmerilat", fabStyleWater: "Aigua en moviment", fabStyleTint: "Desenfocament amb tint",
      tagStyle: "Identificador de lliga", tagStyleHint: "Com distingir cada lliga que segueixes, a més del color",
      tagStyleLetters: "Lletres", tagStyleNumbers: "Números", tagStyleSymbols: "Símbols",
      favTeam: "Equip preferit", favTeamPlaceholder: "Ex: Ribes, C.D.",
      favTeamHint: "Es destacarà a la classificació i als resultats d'aquesta lliga",
      favWallpaper: "Fons de pantalla amb el seu escut", favWallpaperHint: "S'usa l'escut del preferit de la lliga que tinguis oberta (o el de la primera lliga amb preferit, si aquesta no en té)",
      favWallpaperNoEscudo: "Activat, però de moment no hem trobat cap escut per fer servir",
      wallpaperOpacity: "Transparència de l'escut",
      standings: "Classificació", results: "Resultats", scorers: "Golejadors", calendar: "Calendari",
      pos: "Pos", team: "Equip", played: "PJ", won: "PG", drawn: "PE", lost: "PP",
      gf: "GF", ga: "GC", gd: "DG", pts: "Pts", matchday: "Jornada",
      byeLabel: "Descansa", byeHeroMsg: "El teu equip descansa aquesta jornada. Ens veiem a la següent!",
      noData: "Sense dades disponibles", noMatches: "No hi ha partits en aquesta jornada",
      noDataTitle: "No s'han pogut carregar les dades", noDataHint: "Pot ser que la web de la FCF estigui fallant en aquest moment. Prova a actualitzar.",
      noScorers: "Encara no tenim dades de golejadors connectades per a aquesta competició",
      settingsHint: "Email, aparença i fins a 5 lligues preferides",
      splashTagline: "Resultats i estadístiques en directe", openSettings: "Ajustos",
      required: "Completa temporada, disciplina, competició i grup",
      invalidEmail: "Email no vàlid", alreadyAdded: "Aquesta lliga ja és a preferits", vs: "vs",
      shareLeague: "Comparteix aquesta lliga", shareLeagueText: "Et convido a seguir aquesta lliga amb mi a NouFutbolCAT:",
      shareLinkCopied: "Enllaç copiat! Ja el pots enviar.",
      shareLinkError: "No s'ha pogut generar l'enllaç. Torna-ho a provar d'aquí un moment.",
      acta: "Acta del partit", teamSheet: "Fitxa de l'equip", fieldInfo: "Camp de joc",
      form: "Forma", last5: "Últims partits", clickResultHint: "Toca per veure l'acta",
      goals: "Gols", cards: "Targetes", timeline: "Cronologia",
      lineups: "Alineacions", substitutes: "Suplents", captain: "Capità", goalkeeper: "Porter",
      referees: "Àrbitres", openMaps: "Obrir als mapes", notAvailable: "No disponible",
      mapNotAvailable: "No tenim la ubicació exacta d'aquest camp",
      home: "Local", away: "Visitant", venueHome: "Casa", venueAway: "Fora", noEvents: "Sense esdeveniments registrats", venue: "Camp",
      points: "Punts", formDetail: "Últims resultats", clickResult: "Toca un resultat per veure l'acta",
      confirmDelete: "Eliminar aquesta lliga?", confirmDeleteHint: "Es traurà de les teves preferides.",
      cancel: "Cancel·lar", editAlias: "Editar àlies", aliasPlaceholder: "Ex: Lliga Hector Cubelles",
      saveAlias: "Desar àlies", skip: "Ometre",
      aliasModalTitle: "Lliga afegida!", aliasModalHint: "Posa-li un nom curt per reconèixer-la fàcilment (opcional)",
      username: "Nom d'usuari", usernameHint: "Així et veuran en comentaris i travesses",
      profilePromptIntro: "Fa temps que fas servir l'app — ens ajudaria molt conèixer-te una mica millor per seguir millorant-la. És opcional.",
      save: "Desar", editName: "Editar", followedCount: "actives",
      champions: "Champions", europa: "Europa", relegation: "Descens",
      yourTeam: "El teu equip", matchOfYourTeam: "Partit del teu equip", final: "FINAL", scheduled: "Programat", live: "EN DIRECTE",
      myMatches: "Els meus partits", otherTeams: "Resta d'equips", upcomingMatches: "Pròxims partits", viewField: "Veure camp",
      suspended: "SUSPÈS", postponed: "AJORNAT", rescheduled: "Partit ajornat fora del seu ordre",
      restOfMatches: "Resta de partits", restOfScorers: "Resta de golejadors",
      welcomeTitle: "Benvingut a nouFutbolCAT!", welcomeSubtitle: "Abans de començar",
      welcomeBody: "Si vols, escriu el teu email — és opcional, i només serveix per guardar les teves lligues preferides. Ara afegeix almenys una lliga per seguir els seus resultats; un cop afegida, podràs marcar el teu equip preferit i posar el seu escut com a fons de pantalla.",
      welcomeStart: "Començar",
      forceReload: "Actualitzar dades de la FCF", forceReloadShort: "Actualitzar", forceReloadHint: "Torna a consultar la web de la FCF per si les dades han canviat",
      installBannerTitle: "Instal·la l'app", installBannerBody: "És opcional, però millora especialment l'experiència visual i de navegació: pantalla completa, sense la barra del navegador.",
      installBannerCta: "Instal·la", installBannerDismiss: "Ara no",
      installSettingsTitle: "Instal·la l'app", installSettingsHint: "Accés directe des de la pantalla d'inici, a pantalla completa",
      installSettingsHintIOS: "T'expliquem com afegir-la a la pantalla d'inici en 3 passos",
      iosModalTitle: "Instal·la l'app a l'iPhone/iPad",
      iosModalNote: "És opcional, però millora especialment l'experiència visual i de navegació: pantalla completa, sense la barra del navegador.",
      iosStep1: "Toca la icona Compartir a la barra de Safari", iosStep2: "Desplaça't i toca «Afegeix a la pantalla d'inici»",
      iosStep3: "Toca «Afegeix» a la cantonada superior dreta", iosModalClose: "Entesos",
      escudoMissingTitle: "Escut no trobat", escudoMissingBody: "La Federació Catalana no té l'escut del teu equip preferit.",
      escudoMissingAsk: "Vols buscar-lo tu mateix?", escudoSearchNow: "Sí, buscar", escudoSearchLater: "Ara no",
      escudoSearchResultsTitle: "Tria l'escut correcte", escudoSearchLoading: "Cercant…",
      escudoSearchEmpty: "No s'ha trobat cap resultat per a aquest nom.",
      escudoSearchErrorMsg: "No s'ha pogut completar la cerca. Torna-ho a provar més tard.",
      escudoSearchClose: "Tancar",
      contactAdmin: "Contacta amb nosaltres", contactAdminHint: "Alguna cosa no funciona bé, o tens un suggeriment?",
      contactModalTitle: "Envia'ns un missatge", contactModalHint: "El llegirem i, si cal, et respondrem a l'email que tinguis posat al teu perfil.",
      contactPlaceholder: "Escriu aquí el teu missatge…", contactSend: "Enviar missatge",
      contactSent: "Gràcies! Hem rebut el teu missatge.", contactError: "No s'ha pogut enviar. Torna-ho a provar d'aquí un moment.",
      restoredFromCloud: "Hem recuperat les teves lligues guardades! Ja pots seguir on ho vas deixar.",
      rewardUnlockedTitle: "Nou logro desbloquejat!", rewardBody: "Has desbloquejat {reward}. Pots aplicar-lo ara o deixar-ho per més tard, des d'Ajustos.",
      rewardApply: "Aplicar ara", rewardLater: "Més tard",
      contactEmpty: "Escriu alguna cosa abans d'enviar-ho",
      clubTeamsTitle: "Equips del club", clubTeamsSubtitle: "Toca un equip per seguir-lo",
      clubTeamsLoading: "Carregant equips…",
      clubTeamsResolvingLabel: "Comprovant quins equips tenen lliga en curs…",
      clubTeamsLoadError: "No s'han pogut carregar els equips d'aquest club.",
      clubTeamsEmpty: "Cap equip d'aquest club té una lliga en curs encara.",
      clubTeamsInactiveNote: "{n} equip d'aquest club no té lliga assignada encara i no es mostra aquí.",
      clubTeamsInactiveNotePlural: "{n} equips d'aquest club no tenen lliga assignada encara i no es mostren aquí.",
      clubTeamAdded: "Afegida la lliga de {team}! Pots afegir {n} lliga més.",
      clubTeamAddedPlural: "Afegida la lliga de {team}! Pots afegir {n} lligues més.",
      clubTeamAddedMax: "Afegida la lliga de {team}! Ja tens el màxim de {n} lligues.",
      clubTeamNotFound: "{team} no sembla tenir encara cap lliga assignada (sense partits programats aquesta temporada). Pot ser que la FCF encara no li hagi generat el calendari — contacta amb el club per a més informació, o torna-ho a provar més endavant.",
      clubTeamAlreadyAdded: "Ja segueixes la lliga de {team}.",
      addLeagueByLeague: "Per lliga", addLeagueByClub: "Per club",
      clubSearchPlaceholder: "Nom del club (p. ex. Cornellà)",
      clubSearchHint: "Escriu almenys 2 lletres del nom del club, tria'n un de la llista i després l'equip que segueixes.",
      clubSearchLoading: "Cercant clubs…",
      clubSearchError: "No s'han pogut cercar clubs. Torna-ho a provar d'aquí un moment.",
      clubSearchEmpty: "No hem trobat cap club amb aquest nom.",
      favoritasNextUnlock: "Desbloqueges fins a {n} lligues a les {v} visites (portes {c}).",
      requestMoreLeagues: "Demanar més lligues", requestMoreLeaguesSent: "Ja li hem demanat al Ruben",
      requestMoreLeaguesHint: "Li arribarà un missatge demanant-li que et pugi el límit.",
      requestMoreLeaguesSentToast: "Enviat! En Ruben veurà la teva petició.",
      requestMoreLeaguesText: "Hola Ruben, em deixes afegir més lligues?? porfi porfi 🙏"
    }
  };

  /** fcf.cat no envía cabeceras CORS, así que un navegador nunca puede leer
   *  su respuesta en directo (aunque el status sea 200 OK). Se probaron
   *  varios proxies CORS públicos gratuitos (proxy.cors.sh, allorigins.win,
   *  corsproxy.io, codetabs) y los cuatro fallaron a la vez en producción
   *  (uno exige clave, otro da 500, otro se cuelga sin responder) — es el
   *  problema de fondo de depender de servicios gratuitos de terceros:
   *  pueden romperse sin aviso en cualquier momento. Ahora se usa un proxy
   *  propio (Cloud Function "fcfProxy", ver /functions/index.js): pide a
   *  fcf.cat servidor-a-servidor (ahí CORS no aplica, es solo una
   *  restricción de navegador) y devuelve la respuesta con las cabeceras
   *  CORS que sí necesita el navegador. FETCH_TIMEOUT_MS evita que una
   *  función lenta o caída deje la petición colgada para siempre. */
  // Las IPs de salida de Google Cloud (cualquier región) y de Deno Deploy
  // quedaron bloqueadas por CloudFront delante de fcf.cat — confirmado que
  // es un bloqueo por categoría "proveedor de hosting", no una IP concreta.
  // El proxy real ahora vive en Cloudflare Workers (cf-worker.js),
  // confirmado que SÍ responde: devuelve JSON real de fcf.cat sin bloqueo.
  var FCF_PROXY_CF = "https://noufutbolcat.esotericapp.workers.dev/";
  // Diagnóstico A/B (panel admin → "Diagnòstic: proveïdor del proxy FCF"):
  // deja probar si la Cloud Function antigua (la que supuestamente estaba
  // bloqueada) sigue fallando hoy, SIN tocar el comportamiento normal de
  // nadie — el interruptor vive en localStorage, no en Firestore/config
  // compartida, así que activarlo en un navegador de admin no cambia nada
  // para el resto de usuarios: cada uno sigue con Cloudflare por defecto.
  var FCF_PROXY_GCF = "https://europe-west1-noufutbolcat.cloudfunctions.net/fcfProxy";
  var FCF_PROXY_PROVIDER_KEY = "newfutbolcat_fcf_proxy_provider";
  var FCF_PROXY_LOG_KEY = "newfutbolcat_fcf_proxy_log";
  var FCF_PROXY_LOG_MAX = 30;
  function activeFcfProxy() {
    try {
      return localStorage.getItem(FCF_PROXY_PROVIDER_KEY) === "gcf"
        ? { url: FCF_PROXY_GCF, id: "gcf" }
        : { url: FCF_PROXY_CF, id: "cf" };
    } catch (e) {
      return { url: FCF_PROXY_CF, id: "cf" };
    }
  }
  function logFcfProxyAttempt(entry) {
    try {
      var log = JSON.parse(localStorage.getItem(FCF_PROXY_LOG_KEY) || "[]");
      log.push(entry);
      if (log.length > FCF_PROXY_LOG_MAX) log = log.slice(log.length - FCF_PROXY_LOG_MAX);
      localStorage.setItem(FCF_PROXY_LOG_KEY, JSON.stringify(log));
    } catch (e) {}
  }
  var FETCH_TIMEOUT_MS = 8000;
  // Confirmado con datos reales (octubre 2026): la FCF, cuando está
  // saturada, no devuelve un error HTTP — responde 200 OK con un cuerpo que
  // PARECE válido pero está vacío y lleva un campo "error" colado dentro
  // (p.ej. {"data":[],"promociones":[],"error":"Queue limit reached."}).
  // Sin tratarlo como fallo de verdad, se leía como "esta liga no tiene
  // datos" en silencio, sin ningún aviso — ver el chequeo de data.error más
  // abajo. Suele ser transitorio (saturación momentània pròpia de la FCF),
  // así que vale la pena reintentar un parell de cops abans de rendir-se.
  var FCF_FETCH_RETRIES = 2;
  var FCF_FETCH_RETRY_DELAY_MS = 1300;
  // Caché compartida (Firestore, clubTeamsCache/) del modal "Equips del
  // club": resolver a qué liga pertenece cada equipo es caro (decenas de
  // peticiones), así que solo se recalcula si la caché no existe o tiene
  // más de esto — el resto de aperturas del mismo enlace son instantáneas.
  var CLUB_CACHE_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000; // 2 días
  function fcfFetch(urlOrPath, _retriesLeft) {
    var retriesLeft = _retriesLeft == null ? FCF_FETCH_RETRIES : _retriesLeft;
    var url = urlOrPath.indexOf("http") === 0 ? urlOrPath : FCF_BASE + urlOrPath;
    var proxy = activeFcfProxy();
    var full = proxy.url + "?url=" + encodeURIComponent(url);
    var startedAt = Date.now();
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS) : null;
    return fetch(full, { headers: { Accept: "application/json" }, signal: controller ? controller.signal : undefined })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (data == null) throw new Error("Empty");
        // Ver el comentario de FCF_FETCH_RETRIES — un 200 OK con "error"
        // dentro del cuerpo es un fallo real, no datos vacíos legítimos.
        if (data && typeof data === "object" && !Array.isArray(data) && data.error) throw new Error(String(data.error));
        return data;
      })
      .then(function (result) { if (timer) clearTimeout(timer); return result; }, function (err) { if (timer) clearTimeout(timer); throw err; })
      .then(function (result) {
        logFcfProxyAttempt({ t: Date.now(), provider: proxy.id, path: urlOrPath, ok: true, ms: Date.now() - startedAt });
        return result;
      })
      .catch(function (e) {
        var reason = e && e.name === "AbortError" ? "timeout (" + FETCH_TIMEOUT_MS + "ms)" : (e && e.message ? e.message : e);
        var willRetry = retriesLeft > 0;
        logFcfProxyAttempt({ t: Date.now(), provider: proxy.id, path: urlOrPath, ok: false, ms: Date.now() - startedAt, err: String(reason), retrying: willRetry });
        if (willRetry) {
          console.warn("[fcfFetch] " + url + " falló (" + reason + "); reintentando en " + FCF_FETCH_RETRY_DELAY_MS + "ms (" + retriesLeft + " intento(s) más)...");
          return new Promise(function (resolve) { setTimeout(resolve, FCF_FETCH_RETRY_DELAY_MS); })
            .then(function () { return fcfFetch(urlOrPath, retriesLeft - 1); });
        }
        console.error("[fcfFetch] La función proxy falló para " + url + ":", reason);
        throw e instanceof Error ? e : new Error(String(reason));
      });
  }

  /** Buscador de clubs de fcf.cat por nombre (parcial o literal). Usado
   *  tanto cuando el propio usuario busca el escudo de su equipo favorito
   *  (ver checkFavoriteEscudoMissing) como por el buscador de clubs de
   *  "Afegir lliga" (ver selectClubFromSearch) — nunca de forma automática
   *  para todos los usuarios, para no repetir el error de tryActaEscudoBackfill.
   *
   *  Antes esto raspaba el HTML de fcf.cat/ca/clubs?search=... (esa página
   *  se pinta con JavaScript en el navegador, sin API JSON aparte — de ahí
   *  el "parse=clubs" que hacía la propia Cloud Function). Confirmada con el
   *  Network tab la API JSON real que usa esa misma página por debajo —
   *  https://www.fcf.cat/api/clubs/search?q=...&temp=... —, funciona igual
   *  sin sesión iniciada, así que ya no hace falta raspar nada.
   *
   *  Cada fila de la respuesta es en realidad un EQUIPO, no un club — si
   *  varios equipos del mismo club coinciden con la búsqueda, la API ya
   *  solo devuelve una fila "representativa" por club (visto con datos
   *  reales) — así que aquí solo se usa para resolver QUÉ CLUBS existen con
   *  ese nombre (id + nombre + escudo); la lista completa de equipos de un
   *  club concreto sigue pidiéndose aparte con fetchClubInfo().
   *
   *  "temp" (valor de temporada, p. ej. "21") se recibe como parámetro en
   *  vez de leerse de temporadas.value: esta función vive FUERA de setup()
   *  (junto a fcfFetch/fetchClubInfo, reutilizable sin depender del estado
   *  reactivo de la app), así que no tiene acceso a ese ref — quien la
   *  llama desde dentro de setup() sí lo tiene y se lo pasa. */
  function searchClubs(query, temp) {
    var q = (query || "").trim();
    if (q.length < 2) return Promise.resolve([]);
    var target = "https://www.fcf.cat/api/clubs/search?q=" + encodeURIComponent(q) + (temp ? "&temp=" + encodeURIComponent(temp) : "");
    var full = activeFcfProxy().url + "?url=" + encodeURIComponent(target);
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS) : null;
    return fetch(full, { headers: { Accept: "application/json" }, signal: controller ? controller.signal : undefined })
      .then(function (res) { if (!res.ok) throw new Error("HTTP " + res.status); return res.json(); })
      .then(function (data) {
        var rows = (data && data.data) || [];
        var seen = {}; var out = [];
        rows.forEach(function (r) {
          var id = r && r.codclub;
          if (!id || seen[id]) return;
          seen[id] = true;
          out.push({ id: id, name: (r.nombre_club || "").trim(), escudoUrl: r.fichero ? escudoUrl(r.fichero) : "" });
        });
        return out;
      })
      .then(function (result) { if (timer) clearTimeout(timer); return result; }, function (err) { if (timer) clearTimeout(timer); throw err; });
  }

  /** Ficha de un club (equipos con nombre/categoría) para el enlace "?club="
   *  compartido desde admin: a diferencia de searchClubs() (que scrapea HTML
   *  porque fcf.cat/ca/clubs?search= pinta los resultados con JavaScript en
   *  el navegador), la página de UN club concreto SÍ hace una llamada real a
   *  JSON — https://www.fcf.cat/api/clubs/{id} — confirmada mirando el
   *  Network tab del navegador (el HTML de esa página, en cambio, llega
   *  vacío con un "Carregant…", igual que la de búsqueda). Al ser JSON de
   *  verdad, no hace falta "parse=" ni scraping: el proxy genérico basta. */
  function fetchClubInfo(clubId) {
    var target = "https://www.fcf.cat/api/clubs/" + encodeURIComponent(clubId);
    var full = activeFcfProxy().url + "?url=" + encodeURIComponent(target);
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS) : null;
    return fetch(full, { headers: { Accept: "application/json" }, signal: controller ? controller.signal : undefined })
      .then(function (res) { if (!res.ok) throw new Error("HTTP " + res.status); return res.json(); })
      .then(function (data) {
        if (!data || !data.data) throw new Error("Empty");
        return data.data; // { info, teams, people }
      })
      .then(function (result) { if (timer) clearTimeout(timer); return result; }, function (err) { if (timer) clearTimeout(timer); throw err; });
  }

  /** Clave estable del lunes de la semana que contiene "d" — no es el número
   *  de semana ISO real, solo un identificador único por semana natural,
   *  suficiente para contar "en cuántas semanas distintas hubo visita". */
  function mondayKeyOf(d) {
    var date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var dow = (date.getDay() + 6) % 7; // lunes=0 ... domingo=6
    date.setDate(date.getDate() - dow);
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  }
  /** Racha de SEMANAS consecutivas con al menos una visita, contando hacia
   *  atrás desde la semana actual. Se llama justo después de registrar la
   *  visita de hoy en "daily", así que si esta es la primera semana de una
   *  racha nueva, devuelve 1 (no 0). */
  function computeStreak(daily) {
    daily = daily || {};
    var weeksWithVisit = {};
    Object.keys(daily).forEach(function (dayKey) {
      var parts = dayKey.split("-");
      if (parts.length !== 3) return;
      var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      weeksWithVisit[mondayKeyOf(d)] = true;
    });
    var streak = 0;
    var cursor = new Date();
    for (;;) {
      if (!weeksWithVisit[mondayKeyOf(cursor)]) break;
      streak++;
      cursor.setDate(cursor.getDate() - 7);
    }
    return streak;
  }
  /** Últimas "count" semanas (incluida la actual), con si hubo visita o no
   *  en cada una — para pintar el trail visual de puntos de la racha. */
  function recentWeeksPresence(daily, count) {
    daily = daily || {};
    var weeksWithVisit = {};
    Object.keys(daily).forEach(function (dayKey) {
      var parts = dayKey.split("-");
      if (parts.length !== 3) return;
      var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      weeksWithVisit[mondayKeyOf(d)] = true;
    });
    var out = [];
    var today = new Date();
    for (var i = count - 1; i >= 0; i--) {
      var c = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i * 7);
      var k = mondayKeyOf(c);
      out.push({ key: k, present: !!weeksWithVisit[k], isCurrent: i === 0 });
    }
    return out;
  }
  /** Compara la racha y las visitas totales contra MILESTONES y desbloquea
   *  los que corresponda (guardado en localStorage, sin repetir). Un logro
   *  desbloqueado no se puede volver a bloquear aunque la racha se rompa
   *  después — es una recompensa ganada, no un estado en directo.
   *  enabledMap (opcional) son los "config/milestones" que haya desactivado
   *  el admin: un logro desactivado deja de poder desbloquearse de nuevo,
   *  pero uno ya desbloqueado antes de desactivarlo se queda ganado. */
  function checkMilestones(daily, totalVisits, enabledMap) {
    var streak = computeStreak(daily);
    try { localStorage.setItem(STREAK_KEY, String(streak)); } catch (e) {}
    var unlocked = [];
    try { unlocked = JSON.parse(localStorage.getItem(UNLOCKS_KEY) || "[]"); } catch (e) { unlocked = []; }
    var changed = false;
    MILESTONES.forEach(function (m) {
      if (unlocked.indexOf(m.id) !== -1) return;
      if (enabledMap && enabledMap[m.id] === false) return;
      var progress = m.type === "streak" ? streak : totalVisits;
      if (progress >= m.threshold) { unlocked.push(m.id); changed = true; }
    });
    if (changed) { try { localStorage.setItem(UNLOCKS_KEY, JSON.stringify(unlocked)); } catch (e) {} }
    return { streak: streak, unlocked: unlocked };
  }

  function escudoUrl(filename) {
    if (!filename) return null;
    // Los escudos de la FCF son solo un nombre de archivo relativo a
    // ESCUDO_BASE, pero los de config/escudoOverrides (buscador de clubs de
    // fcf.cat) llegan como URL absoluta — no hay que volver a prefijarlos.
    if (/^https?:\/\//i.test(filename)) return filename;
    return ESCUDO_BASE + filename;
  }

  /** Cuando no hay escudo real (ni de la FCF ni de ningún fallback), en vez
   *  de un genérico "⚽" para todos los equipos (que quedaba muy pobre en una
   *  app tan visual), se genera una insignia con las iniciales del club y un
   *  color determinista — así cada equipo se ve distinto y consistente
   *  incluso sin escudo real, en vez de una fila de balones idénticos. */
  var BADGE_COLORS = ["#E2564C", "#5B6EF5", "#D9A441", "#5DBE8A", "#C566E0", "#4FB8C9", "#E08A3C", "#8C9EFF"];
  var CLUB_PREFIX_WORD = /^(c\.?f\.?|u\.?e\.?|c\.?e\.?|f\.?c\.?|u\.?d\.?|c\.?d\.?|a\.?e\.?|penya|club|associacio|agrupacio)$/i;
  function hashString(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
    return Math.abs(h);
  }
  function teamInitials(name) {
    var raw = (name || "").trim();
    if (!raw) return "?";
    var words = raw.split(/\s+/).filter(function (w) { return w && !CLUB_PREFIX_WORD.test(w.replace(/\./g, "")); });
    if (!words.length) words = raw.split(/\s+/);
    if (words.length >= 2) return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
    return (words[0] || "?").slice(0, 2).toUpperCase();
  }
  function teamBadgeColor(name) {
    return BADGE_COLORS[hashString(normalizeTeamName(name)) % BADGE_COLORS.length];
  }
  var dominantColorCache = {};
  /** Intenta extraer el color dominant real del escut (per pintar el panell
   *  de l'estil "3" de la targeta del favorit amb el SEU color, no amb un
   *  color per hash del nom). Necessita que el servidor de l'escut permeti
   *  llegir els seus píxels entre orígens (CORS); si no ho permet — o la
   *  càrrega falla, o l'escut és gairebé transparent — resol null i qui
   *  crida cau de nou a teamBadgeColor(name), així que mai trenca res: en
   *  el pitjor cas es veu igual que abans. */
  function extractDominantColor(url) {
    if (!url || url.indexOf("data:") === 0) return Promise.resolve(null);
    if (Object.prototype.hasOwnProperty.call(dominantColorCache, url)) return Promise.resolve(dominantColorCache[url]);
    return new Promise(function (resolve) {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          var size = 24;
          var canvas = document.createElement("canvas");
          canvas.width = size; canvas.height = size;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, size, size);
          var data = ctx.getImageData(0, 0, size, size).data;
          var r = 0, g = 0, b = 0, n = 0;
          for (var i = 0; i < data.length; i += 4) {
            var a = data[i + 3];
            if (a < 100) continue; // píxel transparent, no compta
            var rr = data[i], gg = data[i + 1], bb = data[i + 2];
            var max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
            if (max > 235 && (max - min) < 18) continue; // blanc/gris quasi pur: fons habitual de l'escut
            if (max < 25) continue; // negre quasi pur: sol ser contorn/text, no aporta color
            r += rr; g += gg; b += bb; n++;
          }
          var hex = n === 0 ? null : "#" + [r / n, g / n, b / n].map(function (v) {
            var h = Math.round(v).toString(16);
            return h.length < 2 ? "0" + h : h;
          }).join("");
          dominantColorCache[url] = hex;
          resolve(hex);
        } catch (e) {
          dominantColorCache[url] = null;
          resolve(null);
        }
      };
      img.onerror = function () { dominantColorCache[url] = null; resolve(null); };
      img.src = url;
    });
  }
  /** SVG generado al vuelo como data URI: mismo mecanismo tanto si nunca
   *  hubo URL de escudo como si la había pero la imagen real falla al
   *  cargar (404, archivo corrupto…) — @error la sustituye por esta misma
   *  función, así que el resultado final es siempre una insignia, nunca un
   *  hueco vacío. */
  function initialsDataUri(name) {
    var initials = teamInitials(name);
    var color = teamBadgeColor(name);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">' +
      '<rect width="64" height="64" rx="32" fill="' + color + '"/>' +
      '<text x="32" y="34" text-anchor="middle" dominant-baseline="middle" font-family="Inter, sans-serif" font-weight="700" font-size="24" fill="#ffffff">' + initials + '</text>' +
      '</svg>';
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
  }
  /** URL a mostrar en cualquier insignia de equipo: el escudo real si hay
   *  uno, o si no la insignia generada — nunca null, para poder usarse
   *  siempre como :src de un <img> sin necesitar un v-else aparte.
   *
   *  El override (config/escudoOverrides, panel de admin) se mira SIEMPRE
   *  primero, aunque "escudo" ya traiga algo de la FCF: un admin solo añade
   *  un override cuando ya sabe que la FCF va mal para ese equipo, y "va
   *  mal" incluye un campo NO vacío que apunta a una imagen rota (visto de
   *  verdad con Cambrils/Prat — la FCF da un nombre de archivo, pero esa
   *  imagen da 404 en su propio servidor). Comprobar el override solo como
   *  último recurso, como antes, significa que ese campo roto gana siempre
   *  y la corrección del admin nunca llega a usarse en ningún sitio de la
   *  app — que es exactamente lo que se reportó. */
  function badgeUrl(escudo, name) {
    var override = escudoUrl(overrideEscudoFor(name));
    if (override) return override;
    var png = escudoUrl(pngEscudoFor(name));
    if (png) return png;
    return escudoUrl(escudo) || initialsDataUri(name);
  }
  /** Igual que badgeUrl(), pero SIN el último recurso del "escudo" en crudo
   *  que trae la llamada original — ese campo puede llegar en .jpg (ver
   *  comentario largo más abajo) y hay sitios, como els escuts rivals dins
   *  de "Últims 5" a la targeta del favorit, on volem SEMPRE un PNG amb fons
   *  transparent (o, si no n'hi ha cap, la insígnia SVG generada, que també
   *  ho és) — mai una imatge .jpg amb fons sòlid mostrada sense cap
   *  requadre. Es manté l'override de l'admin (config/escudoOverrides): si
   *  ha triat una imatge a mà, es respecta igual que a badgeUrl(). */
  function pngBadgeUrl(escudo, name) {
    var override = escudoUrl(overrideEscudoFor(name));
    if (override) return override;
    var png = escudoUrl(pngEscudoFor(name));
    if (png) return png;
    return initialsDataUri(name);
  }

  /** Comprobado con datos reales: la FCF da el escudo de un mismo equipo en
   *  formato distinto según el endpoint — /api/competition/classificacio
   *  siempre en .png, /api/competition/partidos (Resultats/Calendari/acta)
   *  a veces en .jpg. En vez de adivinar si existe también un .png con el
   *  mismo nombre de archivo en su servidor (arriesgado: si no existe, la
   *  imagen se rompe), se prefiere el .png que YA viene de classificacio
   *  para la liga activa — ver el watch(standings, ...) en setup() que
   *  mantiene activeStandingsEscudos al día. Solo cubre la liga que se está
   *  viendo ahora mismo; si no hay coincidencia, se cae al escudo que trajo
   *  la llamada original (jpg o lo que sea). Función pura fuera de setup(),
   *  como overrideEscudoFor — mismo patrón de espejo a nivel de módulo. */
  var activeStandingsEscudos = []; // [{name, escudo}], solo de la liga activa
  function pngEscudoFor(name) {
    if (!name) return null;
    for (var i = 0; i < activeStandingsEscudos.length; i++) {
      if (activeStandingsEscudos[i].escudo && teamNameMatches(activeStandingsEscudos[i].name, name)) return activeStandingsEscudos[i].escudo;
    }
    return null;
  }

  /** Escudos corregidos a mano (panel de admin, o el propio usuario para su
   *  equipo favorito — ver checkFavoriteEscudoMissing) cuando la FCF no trae
   *  ninguno para ese equipo (config/escudoOverrides en Firestore, clave =
   *  normalizeTeamName). Se carga una sola vez al arrancar — ver
   *  loadEscudoOverrides — igual que themeOverridesData. */
  var escudoOverridesData = null;
  function overrideEscudoFor(name) {
    if (!escudoOverridesData) return null;
    var norm = normalizeTeamName(name);
    if (!norm) return null;
    if (escudoOverridesData[norm]) return escudoOverridesData[norm];
    // El equipo favorito lo escribe el usuario a mano y puede no coincidir
    // exacto con el nombre completo que trae la FCF (p.ej. "Cambrils" en vez
    // de "Fundació UCF Cambrils A", que es como queda guardada la clave del
    // override) — el resto de la cadena de resolución ya compara de forma
    // flexible (teamNameMatches) por este mismo motivo, así que aquí hace
    // falta lo mismo o un override nunca se encontraría desde el favorito.
    var keys = Object.keys(escudoOverridesData);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.indexOf(norm) !== -1 || norm.indexOf(k) !== -1) return escudoOverridesData[k];
    }
    return null;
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

  /** Enlace para compartir una liga (bot\u00f3n "Comparteix aquesta lliga" en
   *  Ajustes): el payload completo de la liga se guarda una vez en Firestore
   *  (shareLinks/{code}, ver createShareLink/resolveShareLink en
   *  firestore-sync.js) y el enlace solo lleva ese c\u00f3digo de 5 caracteres \u2014
   *  antes iba todo codificado en base64 dentro de la propia URL, kilom\u00e9trico
   *  e ilegible. Ver shareLeague() y handleJoinFromLink() m\u00e1s abajo.
   */

  /** Compara de forma flexible (coincidencia exacta o parcial) el nombre de un
   *  equipo cualquiera con el nombre de equipo favorito guardado por el usuario. */
  function teamNameMatches(name, favoriteName) {
    var a = normalizeTeamName(name);
    var b = normalizeTeamName(favoriteName);
    if (!a || !b) return false;
    return a === b || a.indexOf(b) !== -1 || b.indexOf(a) !== -1;
  }

  /** Comprovat amb un cas real (usuari + acta oficial de la FCF): CERRADA/
   *  ESTADO poden marcar un partit com acabat encara que ni tan sols hagi
   *  començat (jornada 1 d'una lliga que arrenca dissabte, marcada com a
   *  "final" dies abans). No sabem per què la FCF ho fa així en aquest cas
   *  concret, però la data d'inici (COMIENZO1) és l'única dada que no
   *  depèn d'aquesta ambigüitat: un partit mai pot estar "jugat" abans de
   *  la seva pròpia hora d'inici. Per això és una condició OBLIGATÒRIA
   *  addicional, mai una alternativa a CERRADA/ESTADO. */
  function hasKickedOff(m) {
    if (!m || !m.COMIENZO1) return true;
    var d = new Date(String(m.COMIENZO1).replace(" ", "T"));
    if (isNaN(d.getTime())) return true;
    return d.getTime() <= Date.now();
  }
  /** Partit SUSPÈS (ajornat per pluja, camp en mal estat, etc.) — CONFIRMAT
   *  amb un cas real (jornada 3, octubre 2026, 7 partits suspesos per
   *  tempestes): la FCF fa servir ESTADO:"3" per a això a /api/competition/
   *  partidos, sense cap altre camp dedicat. CERRADA no és fiable per
   *  distingir-ho (alguns dels 7 partits reals tenien CERRADA:"1" i altres
   *  CERRADA:"0", amb GOLES_CASA/FUERA sempre null) — exactament la causa
   *  dels dos bugs reportats: amb CERRADA:"1" es mostrava "FINAL" amb
   *  marcador buit, i amb CERRADA:"0" es quedava encallat mostrant només
   *  l'hora, com si encara no s'hagués jugat. Es manté com a xarxa de
   *  seguretat qualsevol altre ESTADO no mapejat (0=programat, 1/2=jugat) —
   *  per si la FCF fa servir un codi diferent en una altra categoria/esport
   *  per a suspès/ajornat — i també uns quants noms de camp de text/booleà
   *  plausibles, encara que cap d'ells ha calgut en el cas real comprovat. */
  function isSuspended(m) {
    if (!m) return false;
    // ESTADO de la FCF es la fuente fiable (confirmada contra datos reales:
    // "3" = suspès) — si viene informado, es la ÚNICA autoridad. Antes, un
    // texto que solo CONTUVIERA "apla" (p.ej. "aplaudiment" en un comentario
    // de la acta mientras el partido está en directo) o cualquier ESTADO
    // fuera de 0/1/2/3 (por si la FCF usaba otro código, p.ej. uno de "en
    // joc" todavía no contemplado aquí) bastaban para pisar un ESTADO que en
    // realidad decía que el partido seguía en marcha — así se veían partidos
    // EN DIRECTO marcados como SUSPÈS. Con ESTADO informado como único
    // criterio, ninguna de esas dos heurísticas puede ya anularlo.
    if (m.ESTADO != null && m.ESTADO !== "") return m.ESTADO === "3";
    // Sin ESTADO informado (no debería pasar en la práctica): heurística de
    // texto/booleanos como última red de seguridad.
    var textFields = [m.ESTADO_PARTIDO, m.OBSERVACIONES, m.OBSERVACION, m.RESULTADO, m.MOTIVO, m.INCIDENCIA, m.DESCRIPCION_ESTADO];
    for (var i = 0; i < textFields.length; i++) {
      var v = (textFields[i] == null ? "" : String(textFields[i])).toUpperCase();
      if (v.indexOf("SUSP") !== -1 || v.indexOf("APLA") !== -1) return true;
    }
    var boolFields = [m.SUSPENDIDO, m.SUSPES, m.APLAZADO, m.AJORNAT];
    for (var j = 0; j < boolFields.length; j++) {
      var b = boolFields[j];
      if (b === true || b === "1" || b === 1 || b === "S" || b === "s") return true;
    }
    return false;
  }
  /** Partit AJORNAT — CONFIRMAT amb un cas real (jornada 2, octubre 2026):
   *  la FCF fa servir ESTADO:"2" per a un partit que encara no s'ha
   *  començat a jugar i s'ha reprogramat (sense CERRADA ni GOLES). És un
   *  concepte diferent de "suspès" (ESTADO:"3", el partit va arribar a
   *  començar i es va interrompre): un ajornat ni tan sols ha trepitjat la
   *  gespa. Abans ESTADO:"2" es tractava (per error) com a "partit jugat"
   *  dins matchIsPlayed() — amb l'hora de COMIENZO1 ja passada, això feia
   *  que un partit ajornat es mostrés com "Final" amb marcador null-null. */
  function isAjornat(m) {
    return !!(m && m.ESTADO === "2");
  }
  /** Partit EN DIRECTE amb marcador provisional — CONFIRMAT amb un cas real
   *  (jornada 2, octubre 2026, partit seguit en directe de principi a fi):
   *  la FCF fa servir ESTADO:"6" durant tot el tram en directe (almenys pel
   *  descans — no s'ha pogut confirmar encara si 1a part/2a part tenen un
   *  codi propi o comparteixen aquest mateix "6"). Es fa servir com a
   *  reforç de l'heurística hasScore() (gols>0), que per si sola fallaria
   *  amb un marcador en directe 0-0. */
  function isLive(m) {
    return !!(m && m.ESTADO === "6");
  }
  function matchIsPlayed(m) {
    if (isSuspended(m) || isAjornat(m)) return false;
    return (m.CERRADA === "1" || m.ESTADO === "1") && hasKickedOff(m);
  }

  function dateKeyOf(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function shiftDateKey(dateKey, days) {
    var d = new Date(dateKey + "T00:00:00");
    d.setDate(d.getDate() + days);
    return dateKeyOf(d);
  }
  /** Fecha (solo AAAA-MM-DD) de inicio de una jornada: la más temprana de
   *  las fechas PROGRAMADAS (COMIENZO1) de sus partidos. Se usa tal cual
   *  venga de la FCF, sin mirar CERRADA/ESTADO — así un partido aplazado
   *  (cuya fecha real de celebración puede ser semanas después) no cambia
   *  qué jornada "toca" mostrar: los aplazamientos casi siempre retrasan un
   *  partido, nunca lo adelantan, así que no afectan a la fecha MÍNIMA de
   *  su jornada. Ignorar aplazamientos es intencional (pedido explícito):
   *  Resultats/Calendari siguen el desarrollo normal de la competició por
   *  fechas programadas, no por si un partido concreto se jugó de verdad. */
  function jornadaStartDate(matches) {
    var min = null;
    (matches || []).forEach(function (m) {
      var d = String(m.COMIENZO1 || "").slice(0, 10);
      if (d.length === 10 && (!min || d < min)) min = d;
    });
    return min;
  }
  /** Última jornada (de jornadaKeys, en orden ascendente de número) cuya
   *  fecha de inicio, desplazada "dayShift" días, ya ha llegado hoy.
   *  dayShift=0 da la jornada que se está jugando de verdad hoy (base para
   *  Calendari, que enseña esa +1). dayShift=-1 da la jornada de Resultats:
   *  se adelanta un día antes de que empiece la siguiente, para que el
   *  cambio de jornada no coincida con el primer partido del fin de semana
   *  (p.ej. si la jornada 2 empieza el sábado, Resultats ya enseña la
   *  jornada 2 desde el viernes, no desde el propio sábado). */
  function latestJornadaByDate(partidosByJornada, jornadaKeys, dayShift) {
    var todayKey = dateKeyOf(new Date());
    var current = jornadaKeys[0] || null;
    for (var i = 0; i < jornadaKeys.length; i++) {
      var start = jornadaStartDate(partidosByJornada[jornadaKeys[i]]);
      var cutover = start ? shiftDateKey(start, dayShift) : null;
      if (!cutover || cutover <= todayKey) current = jornadaKeys[i];
      else break;
    }
    return current;
  }

  /** "DESCANSO" no es un equipo real: es como la FCF marca que a un equipo
   *  le toca librar esa jornada por no tener rival (número impar de equipos
   *  en el grupo). Ese "partido" no debe contar ni como equipo en la tabla
   *  ni como partido jugado para el equipo que descansa, ni pintarse como
   *  un partido normal en Resultats/Calendari (ver isByeMatch/byeTeam).
   *  El nombre viene como "DESCANSO" (es) o "Descans"/"Descansa" (cat) según
   *  el idioma de la competición, y el código de equipo llega vacío o a
   *  "0". Comprobamos las dos cosas para no depender de un único texto
   *  exacto. A nivel de módulo (no dentro de computeStandings) porque
   *  también lo usa la plantilla de Resultats/Calendari. */
  function isDescanso(name, code) {
    var n = (name || "").trim().toUpperCase();
    if (n.indexOf("DESCAN") === 0) return true;
    if (!code || code === "0") return true;
    return false;
  }
  /** Un "partido" es de descanso si cualquiera de los dos lados lo es —
   *  la FCF siempre lo pone como rival, nunca como local y visitante a la
   *  vez, pero comprobamos los dos por si acaso. */
  function isByeMatch(m) {
    return isDescanso(m.NOMBRE_CASA, m.CODEQUIPO_CASA) || isDescanso(m.NOMBRE_FUERA, m.CODEQUIPO_FUERA);
  }
  /** El equipo real (no el "DESCANSO" ficticio) de un partido de descanso,
   *  para pintar su escudo/nombre en la tarjeta de "Descansa esta jornada". */
  function byeTeam(m) {
    if (!isDescanso(m.NOMBRE_CASA, m.CODEQUIPO_CASA)) return { id: m.CODEQUIPO_CASA, name: m.NOMBRE_CASA, escudo: m.ESCUDO_CASA };
    return { id: m.CODEQUIPO_FUERA, name: m.NOMBRE_FUERA, escudo: m.ESCUDO_FUERA };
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
        var casaDescansa = isDescanso(m.NOMBRE_CASA, m.CODEQUIPO_CASA);
        var foraDescansa = isDescanso(m.NOMBRE_FUERA, m.CODEQUIPO_FUERA);
        // El equipo real que le toca librar se registra igual (para que no
        // desaparezca de la tabla), pero sin sumarle un partido jugado.
        if (!casaDescansa) ensure(m.CODEQUIPO_CASA, m.NOMBRE_CASA, m.ESCUDO_CASA);
        if (!foraDescansa) ensure(m.CODEQUIPO_FUERA, m.NOMBRE_FUERA, m.ESCUDO_FUERA);
        if (casaDescansa || foraDescansa) return;
        var gc = parseInt(m.GOLES_CASA, 10) || 0;
        var gf = parseInt(m.GOLES_FUERA, 10) || 0;
        // OJO: antes también se contaba como jugado cualquier partido con
        // algún gol marcado (gc||gf > 0), sin mirar CERRADA/ESTADO. Eso era
        // un bug real y comprobado: un partido EN DIRECTO con marcador
        // parcial (p. ej. 3-0 a falta de acabar) se contaba entero en la
        // clasificación, sumando puntos de un partido que todavía no había
        // terminado. Y CERRADA/ESTADO solos tampoco bastan: otro caso real
        // confirmado los tenía marcando "acabado" un partido de la
        // jornada 1 que ni siquiera se había disputado todavía — por eso
        // matchIsPlayed() exige también que ya haya pasado la hora de
        // inicio (COMIENZO1).
        var isPlayed = matchIsPlayed(m);
        if (!isPlayed) return;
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

  /** La FCF también da una clasificación YA CALCULADA por ella misma
   *  (/api/competition/classificacio?grupId=...) — confirmada real por el
   *  usuario con datos reales. computeStandings()/formLast5() de arriba
   *  quedan solo como reserva (si esta petición falla, seguimos mostrando
   *  algo en vez de una pantalla vacía), pero la fuente de verdad para
   *  puntos/posición es esta, no un cálculo nuestro sobre /partidos: así
   *  evitamos depender de nuestra propia interpretación de CERRADA/ESTADO
   *  (que es justo lo que causó el bug de los partidos no jugados).
   *
   *  OJO con "played"/"won"/"drawn"/"lost": en las respuestas reales vistas
   *  hasta ahora, la FCF los manda como cadena de 2 cifras con un 0 de
   *  relleno, pero el orden de las cifras cambia según si el equipo jugó
   *  como local o visitante en su partido más reciente ("01" vs "10" para
   *  el mismo valor real 1) — parece un bug de formato de su lado, no
   *  nuestro. Sumar las dos cifras da el valor correcto en todos los casos
   *  vistos (0-9), pero no hay constancia todavía de cómo se comporta con
   *  un valor real de dos cifras (10 partidos jugados o más) — si algún día
   *  se ve un caso así y esto empieza a fallar, es el primer sitio a mirar.
   *  "points" no tiene este problema (viene como "3.00", sin relleno). */
  function parseFcfCount(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (/^\d\d$/.test(s)) return parseInt(s.charAt(0), 10) + parseInt(s.charAt(1), 10);
    var n = parseInt(s, 10);
    return isNaN(n) ? 0 : n;
  }
  function mapClassificacioRow(row) {
    var team = (row && row.team) || {};
    var gf = parseInt(row.goalsFor, 10) || 0;
    var gc = parseInt(row.goalsAgainst, 10) || 0;
    var pts = parseFloat(row.points);
    return {
      id: team.teamId, name: team.name || "", escudo: team.logo || "",
      pj: parseFcfCount(row.played), g: parseFcfCount(row.won), e: parseFcfCount(row.drawn), p: parseFcfCount(row.lost),
      gf: gf, gc: gc, pts: isNaN(pts) ? 0 : pts, dg: gf - gc
    };
  }
  function mapClassificacio(classificacio) {
    return ((classificacio && classificacio.data) || []).map(mapClassificacioRow);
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
        // Igual que en computeStandings()/matchIsPlayed(): un gol marcado
        // no significa que el partido haya terminado (podría estar en
        // directo), y CERRADA/ESTADO solos tampoco bastan (pueden marcar
        // "acabado" un partido que todavía no ha empezado). Solo cuenta
        // para "últims partits" si matchIsPlayed() lo confirma de verdad.
        var isPlayed = matchIsPlayed(m);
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

  // Tokens de color que se pueden retocar desde el editor de temas del panel
  // de admin (config/themeOverrides en Firestore, clave "temaId|modo"). Se
  // guarda aquí, fuera de setup(), porque applyTheme() también vive fuera
  // (se llama antes de que exista la instancia de Vue) — ver loadThemeOverrides.
  var THEME_TOKENS = ["--bg", "--bg-elevated", "--border", "--text", "--muted", "--muted2", "--muted3", "--muted4", "--accent", "--warn", "--live"];
  var themeOverridesData = null; // {"esmeralda|day": {"--bg-elevated": "#..."}, ...} o null si aún no ha llegado de Firestore

  /** Aplica el tema (acento) y el modo (día/tarde/noche) a <html>. Son dos ejes
   *  independientes: cualquiera de los 4 temas puede ir en día, tarde o noche.
   *  Después de fijar data-theme/data-mode (que activa la paleta base de
   *  estilos.css), aplica encima cualquier retoque de color que el admin haya
   *  guardado para esa combinación exacta desde el editor de temas — o limpia
   *  los de la combinación anterior si esta no tiene ninguno. */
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
    THEME_TOKENS.forEach(function (tok) { root.style.removeProperty(tok); });
    var saved = themeOverridesData && themeOverridesData[theme.id + "|" + mode];
    if (saved) {
      Object.keys(saved).forEach(function (tok) { root.style.setProperty(tok, saved[tok]); });
    }
  }

  var createApp = Vue.createApp, ref = Vue.ref, computed = Vue.computed, watch = Vue.watch, onMounted = Vue.onMounted, reactive = Vue.reactive, nextTick = Vue.nextTick;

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
      /** Qué variante del modal de aviso (.alert-modal) mostrar para el
       *  mensaje actual de "error" — "success" (confeti + check, logros
       *  desbloqueados/liga añadida/mensaje enviado), "warning" (límite
       *  alcanzado, duplicado — no es un fallo, solo "ahora no se puede") o
       *  "error" (fallo real: red, FCF caída, campo obligatorio). Se pone
       *  SIEMPRE junto con el mensaje (showAlert), nunca suelto, para que no
       *  se quede pegado el tono del aviso anterior. */
      var alertKind = ref("error");
      /** Solo para kind "success": empieza en false (check visible, botón
       *  escondido) y pasa a true ~1.15s después para el relevo (check se
       *  desvanece, botón "Cerrar" aparece en su lugar) — para warning/error
       *  no se usa, el botón está visible desde el primer momento (esperar
       *  para poder cerrar un aviso negativo sería mala idea, a diferencia
       *  de un aviso positivo donde ese instante es parte de la gracia). */
      var successRevealed = ref(false);
      var alertGen = 0; // evita que un showAlert() antiguo aún en su setTimeout reviva el relevo de uno más nuevo
      function showAlert(kind, message) {
        alertKind.value = kind;
        error.value = message;
        successRevealed.value = false;
        alertGen++;
        if (kind === "success") {
          var myGen = alertGen;
          setTimeout(function () { if (alertGen === myGen) successRevealed.value = true; }, 1150);
        }
      }
      var email = ref("");
      var userName = ref("");
      var avatarUrl = ref(""); // foto de perfil elegida por el usuario (data URL), opcional
      var favoritas = ref([]);
      /** Estado del último intento de sincronización con Firestore (lo pisa
       *  cada llamada a syncToFirestore(), que se dispara tras casi
       *  cualquier guardado local). Pensado para que el usuario pueda ver
       *  en Ajustes si sus datos están llegando de verdad a la nube o no,
       *  sin tener que abrir la consola del navegador — útil sobre todo
       *  cuando algo bloquea la conexión (bloqueadores de anuncios,
       *  protección de rastreo, red restrictiva...) de forma silenciosa. */
      var syncStatus = reactive({ state: "idle", message: "", at: null }); // state: "idle" | "ok" | "error" | "disabled"
      // El equipo favorito es POR LIGA (cada objeto de favoritas[] lleva su
      // propio favTeam/favTeamEscudo) en vez de un único valor global — así
      // cada liga puede tener su propio escudo de fondo. favTeamEditIdx dice
      // qué fila de la lista de ligas tiene el editor abierto ahora mismo
      // (mismo patrón que aliasEditIdx/aliasDraft, ver startEditAlias).
      var favTeamEditIdx = ref(null);
      var favTeamDraft = ref("");
      var favTeamSuggestOpen = ref(false);
      // El editor de equipo favorito es ahora un modal aparte (antes vivía
      // dentro de cada fila de la lista, con acceso directo a "f" del
      // v-for) — este computed le da al modal la misma referencia sin tener
      // que repetir favoritas[favTeamEditIdx] por todo el template.
      var favTeamEditLeague = computed(function () {
        return favTeamEditIdx.value != null ? favoritas.value[favTeamEditIdx.value] : null;
      });
      // Escudo del equipo favorito no encontrado en ninguna fuente (ver
      // checkFavoriteEscudoMissing): único caso en toda la app donde un
      // usuario normal participa en arreglar un escudo, y solo para el suyo.
      var escudoSearchModalOpen = ref(false);
      var escudoSearchStep = ref("ask"); // "ask" | "results"
      var escudoSearchResults = ref([]);
      var escudoSearchLoading = ref(false);
      var escudoSearchError = ref(false);
      // Aviso en la pestaña Ajustes: si el equipo favorito de alguna liga no
      // tenía escudo y el admin lo acaba de arreglar (config/escudoOverrides),
      // se enciende hasta que el usuario visite Ajustes — ver refreshLeagueFavoriteEscudos.
      var escudoBadgeUnseen = ref(localStorage.getItem(ESCUDO_BADGE_KEY) === "1");
      var teamDirectory = ref([]); // [{name, escudo}] de todos los equipos de las ligas que el usuario sigue, para el autocompletado
      var useFavoriteWallpaper = ref(false); // fondo de pantalla con el escudo del equipo favorito
      var wallpaperOpacity = ref(18); // 0-100, nivel de transparencia del escudo de fondo, a gusto del usuario
      var activeLeagueIdx = ref(0);
      var leagueMenuOpen = ref(false);
      var leaguesAccordionOpen = ref(true);
      var addLeagueOpen = ref(false); // ahora controla el modal de "Añadir liga", no un acordeón
      var addLeagueFieldOpen = ref(null); // "season" | "discipline" | "competition" | "group" | null
      // Segunda forma de añadir liga, alternativa a elegir temporada/
      // disciplina/competició/grup a mano: buscar el CLUB por nombre y
      // elegir uno de sus equipos — reutiliza el mismo modal "Equips del
      // club" que ya existía para el enlace "?club=" de admin (ver
      // openClubTeamsModalFor/selectClubFromSearch más abajo).
      var addLeagueTab = ref("league"); // "league" | "club", dentro del modal "Afegir lliga"
      var clubSearchQuery = ref("");
      var clubSearchResults = ref([]);
      var clubSearchLoading = ref(false);
      var clubSearchError = ref(false);
      var clubSearchSearched = ref(false); // ya se hizo alguna búsqueda de verdad (para no mostrar "sense resultats" con el campo vacío)
      // Valores por defecto para un usuario que entra por primera vez (sin
      // newfutbolcat_prefs guardado todavía). Sirven de red de seguridad si
      // Firestore no responde; si responde, applyRemoteDefaultsIfNew() los
      // sustituye por lo que haya configurado el admin en config/appDefaults.
      var themeId = ref("esmeralda");
      var mode = ref("day"); // "day" | "evening" | "night" — independiente del tema (acento)
      var fontFamilyId = ref("inter");
      var fontSizeId = ref("xl");
      var navStyle = ref("notch"); // "pill" | "notch" — estilo de la barra de navegación inferior
      var fabStyle = ref("water"); // "glass" | "water" | "tint" — efecto del botón circular central (solo con navStyle "notch")
      var tagStyle = ref("symbols"); // "letters" | "numbers" | "symbols" — identificador visual de cada liga seguida
      /** Estilo de la tabla de Classificació (config/standingsLayout, editor
       *  visual del panel de admin — ver loadStandingsLayoutConfig): "block"
       *  (bloque único, semitransparente) o "gapped" (cada fila suelta, con
       *  hueco entre ellas). No es una preferencia de usuario como las de
       *  arriba — se aplica igual a todo el mundo, como los retoques de
       *  tema, así que no vive en newfutbolcat_prefs ni hay UI para
       *  cambiarlo en Ajustes. */
      var standingsStyle = ref("gapped"); // "block" | "gapped"
      var standingsGap = ref(3); // px, solo relevante con standingsStyle "gapped"
      /** Textura por zona (config/standingsTexture) — "texture" es "default"
       *  (deja el patrón de fábrica de esa zona tal cual) o uno de
       *  STANDINGS_TEXTURE_IDS, o "none" (fondo liso, sin textura). */
      var standingsTexture = reactive({
        podium: { texture: "default", opacity: .14, size: null },
        mid: { texture: "default", opacity: .14, size: null },
        danger: { texture: "default", opacity: .14, size: null }
      });
      /** Diseño de la card del equipo favorito en Classificació (config/
       *  favCardStyle, editor del panel de admin) — "1" (escudo de fondo
       *  XXL), "3" (panel dividido), "4" (escudo desbordado con medalla) o
       *  "5" (fondo desenfocado del escudo). */
      var favCardStyle = ref("1");
      var favCardCrestScale = ref(1); // multiplicador (0.8-1.6) del tamaño del escudo, configurable desde el admin
      var favCardFloatLift = ref(28); // px que sobresale el escudo de style-4 por encima de la card, configurable desde el admin
      var favCardFloatLeft = ref(14); // posición horizontal (px) del escudo de style-4, configurable desde el admin

      var temporadas = ref([]);
      var disciplinas = ref([]);
      var competicions = ref([]);
      var grupos = ref([]);
      var competicionsLoading = ref(false);
      var gruposLoading = ref(false);
      var competicionsLoadError = ref(false);
      var gruposLoadError = ref(false);
      var selTemporada = ref("");
      var selDisciplina = ref("");
      var selCompeticio = ref("");
      var selGrupo = ref("");
      var activeTab = ref("standings");
      var partidos = ref({});
      var standings = ref([]);
      // Mantiene al día el espejo a nivel de módulo que usa badgeUrl()/
      // pngEscudoFor() para preferir el escudo en PNG de la liga activa
      // (ver comentario largo junto a pngEscudoFor en la parte de arriba del
      // archivo) — un solo sitio para todos los caminos que tocan
      // standings.value (loadLeagueData, refreshActa...), en vez de
      // actualizarlo a mano en cada uno.
      watch(standings, function (rows) {
        activeStandingsEscudos = (rows || []).map(function (r) { return { name: r.name, escudo: r.escudo }; });
      }, { immediate: true });
      var hasZoneData = computed(function () {
        return standings.value.some(function (row) { return !!row.zona; });
      });
      var scorers = ref([]);
      var scorersLoading = ref(false);
      var scorerTeamFilter = ref(""); // nombre_equipo exacto, o "" = tots els equips
      var scorerFilterOpen = ref(false);
      /** Equips pels quals té sentit filtrar: només els que TENEN algun
       *  golejador (derivat del propi array de scorers, no de standings —
       *  si vingués de standings podríem oferir un equip sense cap
       *  golejador i deixar la llista buida en triar-lo). Deduplicat per
       *  nom (primer escut trobat), ordenat alfabèticament. */
      var scorerTeams = computed(function () {
        var seen = {};
        var out = [];
        scorers.value.forEach(function (p) {
          var name = p && p.nombre_equipo;
          if (!name || seen[name]) return;
          seen[name] = true;
          out.push({ name: name, escudo: p.escudo });
        });
        out.sort(function (a, b) { return a.name.localeCompare(b.name); });
        return out;
      });
      var filteredScorers = computed(function () {
        if (!scorerTeamFilter.value) return scorers.value;
        return scorers.value.filter(function (p) { return p.nombre_equipo === scorerTeamFilter.value; });
      });
      var scorerFilterEscudo = computed(function () {
        var found = scorerTeams.value.find(function (tm) { return tm.name === scorerTeamFilter.value; });
        return found ? found.escudo : "";
      });
      function toggleScorerFilter() { scorerFilterOpen.value = !scorerFilterOpen.value; leagueMenuOpen.value = false; }
      function selectScorerTeamFilter(name) { scorerTeamFilter.value = name; scorerFilterOpen.value = false; }
      var selectedJornada = ref("1");
      var selectedCalJornada = ref("1"); // jornada mostrada en Calendario, independiente de Resultados
      var calActiveTab = ref("mine"); // "mine" (cadena del equip favorit) | "others" (resta d'equips, per jornada)

      var modalType = ref(null);
      var modalLoading = ref(false);
      var modalData = ref(null);
      var actaLineupOpen = reactive({ home: false, away: false }); // desplegable de alineaciones, colapsado por defecto
      /** Com es dibuixen les alineacions dins l'acta — "editorial" (dorsal
       *  tipogràfic gran, un equip desplegable darrere l'altre, el mateix
       *  patró d'acordió que ja hi havia) o "split" (els dos equips en
       *  columnes una al costat de l'altra, sense acordió). Es recorda
       *  entre sessions amb la seva pròpia clau — no forma part del bloc
       *  gran de preferències sincronitzat amb Firestore (PREFS_KEY),
       *  perquè és només un gust visual local, no un ajust de l'app. */
      var lineupDisplayMode = ref((function () {
        try { var v = localStorage.getItem("newfutbolcat_lineup_mode"); return v === "split" ? "split" : "editorial"; } catch (e) { return "editorial"; }
      })());
      function setLineupDisplayMode(m) {
        lineupDisplayMode.value = m;
        try { localStorage.setItem("newfutbolcat_lineup_mode", m); } catch (e) {}
      }
      var confirmDeleteIdx = ref(null);
      var aliasEditIdx = ref(null);
      var aliasDraft = ref("");
      var nameModalOpen = ref(false);
      var nameDraft = ref("");
      var emailDraft = ref("");
      var profilePromptActive = ref(false); // true cuando el modal de perfil se ha abierto SOLO porque lo ofrecimos nosotros (ver maybeOfferProfilePrompt) — cambia el texto de cabecera por uno más explicativo
      var aliasModalOpen = ref(false); // se abre justo tras añadir cualquier liga, para ofrecer un alias
      var aliasModalDraft = ref("");
      var aliasModalIdx = ref(null);
      var welcomeModalOpen = ref(false); // se abre una única vez, la primera vez que se usa la app
      var contactModalOpen = ref(false);
      var contactDraft = ref("");
      var contactSending = ref(false);
      // Modal "equips del club" (enlace "?club=" generado desde admin, ver
      // handleClubLinkFromUrl() y addTeamFromClub() más abajo).
      var clubTeamsModalOpen = ref(false);
      var clubTeamsLoading = ref(false);
      var clubTeamsLoadFailed = ref(false);
      var clubInfo = ref(null); // { info: {...}, teams: [...] } — ver fetchClubInfo()
      var clubTeamsResolving = ref(false); // true mientras se resuelven TODOS los equipos a la vez, ver resolveAllClubTeams()
      var clubTeamsResolveProgress = reactive({ done: 0, total: 0 }); // para no parecer colgado en clubes con muchas categorías
      var clubTeamsResolution = reactive({}); // codequipo -> favorita ya resuelta, o null si esa temporada/categoria no tiene liga asignada
      var clubTeamsAddedIds = reactive({}); // codequipo -> "added" | "duplicate", para pintar cada fila ya añadida
      // Solo se listan los equipos con liga en curso de verdad (los que
      // resolveAllClubTeams() ha podido emparejar con partidos reales) — un
      // equipo sin liga asignada todavía en la FCF no tiene sentido
      // ofrecerlo para "afegir", así que se oculta en vez de mostrar un
      // botón que siempre fallaría.
      // Se muestra en cuanto se abre el modal (no se espera a resolver
      // nada): incluye los equipos todavía "pendientes de comprobar" (ni
      // siquiera están en clubTeamsResolution) junto a los ya confirmados
      // con liga — así la lista aparece al instante en vez de detrás de un
      // spinner de medio minuto. Solo desaparecen (nunca aparecen) los que
      // se van confirmando SIN liga, en cuanto llega su resultado.
      // OJO: el operador "in" (no Object.prototype.hasOwnProperty.call), a
      // propósito — con objetos reactive() de Vue, "in" se rastrea bien
      // para recalcular el computed cuando se añade la clave, pero
      // hasOwnProperty.call() NO se rastreaba (bug real encontrado en
      // pruebas: la lista dejaba de actualizarse aunque los datos ya
      // estuvieran bien, porque este computed se quedaba con el valor
      // calculado la primera vez, antes de que llegara ningún resultado).
      var clubVisibleTeams = computed(function () {
        if (!clubInfo.value || !clubInfo.value.teams) return [];
        return clubInfo.value.teams.filter(function (tm) {
          return !(tm.codequipo in clubTeamsResolution) || !!clubTeamsResolution[tm.codequipo];
        });
      });
      var clubInactiveCount = computed(function () {
        if (!clubInfo.value || !clubInfo.value.teams) return 0;
        return clubInfo.value.teams.filter(function (tm) { return (tm.codequipo in clubTeamsResolution) && !clubTeamsResolution[tm.codequipo]; }).length;
      });

      var jornadas = computed(function () {
        return Object.keys(partidos.value).map(Number).sort(function (a, b) { return a - b; }).map(String);
      });
      var activeLeague = computed(function () {
        return favoritas.value[activeLeagueIdx.value] || null;
      });
      var hasAnyFavoriteTeam = computed(function () {
        return favoritas.value.some(function (f) { return !!f.favTeam; });
      });
      /** El escudo de fondo es siempre el de la liga que se está viendo ahora
       *  mismo (activeLeague) — sin caer al de ninguna otra liga si esta en
       *  concreto no tiene equipo favorito o escudo: cada liga muestra su
       *  propio fondo (o ninguno), nunca el "prestado" de otra. */
      var favoriteWallpaperUrl = computed(function () {
        if (!useFavoriteWallpaper.value) return null;
        var active = activeLeague.value;
        return (active && active.favTeamEscudo) ? escudoUrl(active.favTeamEscudo) : null;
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
      /** Color dominant real de l'escut del favorit, per l'estil "3" de la
       *  targeta (panell). Mentre no es resol (o el servidor de l'escut no
       *  permet llegir-ne els píxels) es fa servir teamBadgeColor(name) —
       *  ho decideix el propi binding a index.html, aquí només es calcula
       *  el valor quan hi ha un candidat nou. */
      var favCrestDominantColor = ref(null);
      var favoriteCrestUrl = computed(function () {
        var league = activeLeague.value;
        if (!league || !league.favTeam) return null;
        var row = standings.value.find(function (r) { return isFavoriteTeam(r.name); });
        return row ? badgeUrl(row.escudo, row.name) : null;
      });
      watch(favoriteCrestUrl, function (url) {
        if (!url) { favCrestDominantColor.value = null; return; }
        extractDominantColor(url).then(function (hex) { favCrestDominantColor.value = hex; });
      }, { immediate: true });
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

      /** Agrupa una lista de partidos por día (YYYY-MM-DD de COMIENZO1),
       *  ordenados cronológicamente — una jornada casi siempre se juega en
       *  más de una fecha (sábado y domingo, típicamente), así que tanto
       *  Calendari como Resultats necesitan el mismo agrupado. */
      function groupMatchesByDay(matches) {
        var all = (matches || []).slice();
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
      }
      /** Calendario: partidos de la jornada seleccionada (selectedCalJornada),
       *  agrupados por día. */
      var calendarGroups = computed(function () {
        return groupMatchesByDay(partidos.value[selectedCalJornada.value] || []);
      });
      /** Resultats: partidos de la jornada seleccionada (selectedJornada),
       *  agrupados por día — sin contar el partido del equipo favorito, que
       *  ya se destaca aparte en la tarjeta grande de arriba. */
      var resultsGroups = computed(function () {
        return groupMatchesByDay(currentMatches.value.filter(function (x) {
          return !(isFavoriteTeam(x.NOMBRE_CASA) || isFavoriteTeam(x.NOMBRE_FUERA));
        }));
      });
      /** Fecha real (ms) de un partido, a partir de COMIENZO1 — base común
       *  para ordenar por fecha en vez de por número de jornada (ver
       *  favTeamChain/othersByJornada: una jornada aplazada varios meses,
       *  con nueva fecha ya asignada por la FCF, debe reubicarse donde le
       *  toca cronológicamente, no quedarse encajada entre las jornadas
       *  vecinas por número). */
      function matchDateMs(m) {
        return new Date(String((m && m.COMIENZO1) || "").replace(" ", "T")).getTime() || 0;
      }
      /** Calendari → pestanya "Els meus partits": TOTS els partits del
       *  propi equip de tota la temporada (no només la jornada seleccionada),
       *  ordenats per la data REAL del partit (no pel número de jornada —
       *  una jornada ajornada mesos ha de reubicar-se on toca), amb el
       *  resultat (w/d/l) ja calculat per pintar el node de la cadena —
       *  mateix càlcul que history dins openTeam(). Marca amb isAnchor=true
       *  el primer partit (en ordre de data) de la jornada "actual" o
       *  posterior (veure criteri més avall), perquè la vista pugui fer
       *  scroll fins allà en obrir-se. */
      var favTeamChain = computed(function () {
        var out = [];
        jornadas.value.forEach(function (j) {
          (partidos.value[j] || []).forEach(function (m) {
            if (isByeMatch(m)) return;
            var isH = isFavoriteTeam(m.NOMBRE_CASA);
            var isA = isFavoriteTeam(m.NOMBRE_FUERA);
            if (!isH && !isA) return;
            var r = null;
            if (isPlayed(m)) {
              var gc = parseInt(m.GOLES_CASA, 10) || 0, gf = parseInt(m.GOLES_FUERA, 10) || 0;
              r = gc === gf ? "d" : (isH ? (gc > gf ? "w" : "l") : (gf > gc ? "w" : "l"));
            }
            // dotClass/dotLetter ya resueltos aquí (no en la plantilla): el
            // nodo de la cadena necesita distinguir jugado (w/d/l) de
            // suspendido/en directo/programado, que isPlayed() por sí solo
            // no diferencia (todos son "no jugado").
            var state = matchStateKey(m);
            var dotClass = r || (state === "live" ? "live" : state === "suspended" ? "susp" : state === "postponed" ? "post" : "sch");
            var dotLetter = r === "w" ? "G" : r === "d" ? "E" : r === "l" ? "P" : (state === "live" ? "●" : state === "suspended" ? "!" : state === "postponed" ? "A" : "—");
            out.push({ match: m, jornada: j, isHome: isH, r: r, dotClass: dotClass, dotLetter: dotLetter });
          });
        });
        out.sort(function (a, b) { return matchDateMs(a.match) - matchDateMs(b.match); });
        // Un partit ajornat per suspensió pot acabar reubicat per data entre
        // jornades molt posteriors a la seva (p.ex. jornada 2 jugada entre
        // la 8 i la 9) — es marca outOfOrder=true quan el número de jornada
        // "retrocedeix" respecte al més alt vist fins ara en ordre de data,
        // perquè la plantilla ho pugui ressaltar en comptes de deixar-ho
        // passar com si fos l'ordre natural de la temporada.
        var highestJSeen = -Infinity;
        out.forEach(function (item) {
          var jn = parseInt(item.jornada, 10);
          item.outOfOrder = jn < highestJSeen;
          if (jn > highestJSeen) highestJSeen = jn;
        });
        // L'àncora NO mira si cada partit concret està pendent (una jornada
        // gairebé acabada amb només un parell de partits reubicats mesos
        // després no ha de "retenir" l'àncora): fa servir el mateix criteri
        // de progressió per NÚMERO de jornada que ja fa servir la resta de
        // l'app (latestJornadaByDate, selectedCalJornada) — la jornada justa
        // després de l'última que ja ha començat per data. Es marca el
        // primer partit (en ordre de data) que pertanyi a aquesta jornada o
        // a una de posterior.
        var anchorJ = parseInt(selectedCalJornada.value, 10);
        var anchorIdx = isNaN(anchorJ) ? -1 : out.findIndex(function (item) { return parseInt(item.jornada, 10) >= anchorJ; });
        if (anchorIdx !== -1) out[anchorIdx].isAnchor = true;
        return out;
      });
      /** Calendari → pestanya "Resta d'equips": TOTES les jornades (jugades
       *  i pendents, no només les que falten), ordenades per la data real
       *  del seu primer partit NO suspès (una jornada ajornada s'ha de veure
       *  on toca per data, no on toca pel seu número). Cada jornada porta ja
       *  els seus partits agrupats per dia amb groupMatchesByDay(). Es marca
       *  amb isAnchor=true la jornada que coincideix amb selectedCalJornada
       *  — mateix criteri de progressió per número que ja fa servir la resta
       *  de l'app (latestJornadaByDate), perquè una jornada gairebé acabada
       *  amb un parell de partits reubicats mesos després no "retingui"
       *  l'àncora per davant de la jornada que de veritat toca ara. */
      var othersByJornada = computed(function () {
        var groups = jornadas.value.map(function (j) {
          var matches = (partidos.value[j] || []).filter(function (m) { return !isByeMatch(m); });
          // La data de la jornada (per ordenar-la cronològicament) s'ha de
          // basar en els seus partits DE VERITAT (no suspesos): un partit
          // suspès es queda clavat a la seva data vella, i si la deixéssim
          // influir el mínim de la jornada, una jornada ja gairebé jugada
          // (amb només un partit suspès pendent) es colaria per davant de
          // la jornada que de veritat toca ara, perquè el seu "mínim" fals
          // sembla més antic del que és. Només si TOTS els partits estan
          // suspesos (no hi ha cap data de referència millor) es fa servir
          // la data de tots.
          var dateBasisMatches = matches.filter(function (m) { var k = matchStateKey(m); return k !== "suspended" && k !== "postponed"; });
          if (!dateBasisMatches.length) dateBasisMatches = matches;
          var dateMs = dateBasisMatches.length ? Math.min.apply(null, dateBasisMatches.map(matchDateMs)) : 0;
          return { jornada: j, days: groupMatchesByDay(matches), dateMs: dateMs, isAnchor: j === selectedCalJornada.value };
        });
        groups.sort(function (a, b) { return a.dateMs - b.dateMs; });
        return groups;
      });
      /** Les dues pestanyes de Calendari mostren TOTA la temporada, però
       *  s'obren sempre pels pròxims partits: salten fins l'element marcat
       *  isAnchor (favTeamChain / othersByJornada) en obrir la pestanya
       *  corresponent o en carregar dades noves (canvi de lliga). */
      /** La pantalla de Calendari (com totes les pantalles) va embolcallada
       *  en un <Transition name="tab-fade" mode="out-in">: amb "out-in" el
       *  Vue no crea el DOM de la pantalla nova fins que la sortida de
       *  l'anterior ha acabat (.14s) — un sol nextTick() no n'hi ha prou,
       *  es resol molt abans que això i es troba chainAnchor/chainScroll
       *  encara inexistents. Per això es reintenta en cada frame fins que
       *  els elements apareixen (o es renuncia després de ~20 frames). */
      function scrollToAnchor(anchorId, scrollerId, triesLeft) {
        nextTick(function () {
          var el = document.getElementById(anchorId);
          var scroller = document.getElementById(scrollerId);
          if (!el || !scroller) {
            if (triesLeft === undefined) triesLeft = 20;
            if (triesLeft > 0) requestAnimationFrame(function () { scrollToAnchor(anchorId, scrollerId, triesLeft - 1); });
            return;
          }
          var delta = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
          scroller.scrollTop += delta - 4;
        });
      }
      function scrollChainToAnchor() { scrollToAnchor("chainAnchor", "chainScroll"); }
      function scrollOthersToAnchor() { scrollToAnchor("othersAnchor", "othersScroll"); }
      watch(calActiveTab, function (v) { if (v === "mine") scrollChainToAnchor(); else scrollOthersToAnchor(); });
      watch(favTeamChain, function () { if (calActiveTab.value === "mine") scrollChainToAnchor(); });
      watch(othersByJornada, function () { if (calActiveTab.value === "others") scrollOthersToAnchor(); });
      // La pantalla de Calendari només es munta al DOM quan s'hi entra per
      // primera vegada (v-if="activeTab === 'calendar'"), així que si les
      // dades ja estaven carregades d'abans (p.ex. es va obrir una altra
      // pestanya primer) cap dels watchers anteriors arriba a disparar-se:
      // no canvien ni calActiveTab ni favTeamChain/othersByJornada en entrar.
      // Cal un disparador propi per a aquest primer cop.
      watch(activeTab, function (v) {
        if (v !== "calendar") return;
        if (calActiveTab.value === "mine") scrollChainToAnchor(); else scrollOthersToAnchor();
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

      var visitCount = ref(0);
      /** Un usuario "coordinador" (entró alguna vez por un enlace de club
       *  generat des de l'admin — ver handleClubLinkFromUrl) es normalment
       *  un entrenador/coordinador que necessita seguir moltes lligues, no
       *  un usuari normal: el seu límit queda fixat a COORDINATOR_FAVORITAS_
       *  LIMIT per sempre, sense passar pels trams normals de visites. */
      var isCoordinator = ref(localStorage.getItem(COORDINATOR_KEY) === "1");
      function markAsCoordinator() {
        if (isCoordinator.value) return;
        isCoordinator.value = true;
        try { localStorage.setItem(COORDINATOR_KEY, "1"); } catch (e) {}
      }
      var maxFavoritas = computed(function () {
        return isCoordinator.value ? COORDINATOR_FAVORITAS_LIMIT : favoritasLimitFor(visitCount.value);
      });
      var nextFavoritasUnlock = computed(function () {
        if (isCoordinator.value) return null; // ya tiene el límite de coordinador, no hay más trams que desbloquear
        var visits = visitCount.value;
        if (visits < 25) return { visits: 25, max: 5 };
        if (visits < 80) return { visits: 80, max: 10 };
        return null; // ya tiene el máximo de tramos (10 ligas)
      });
      var todayVisitCount = ref(0);
      var weekVisitCount = ref(0);
      var currentVisitTabs = ref([]); // pestañas distintas vistas en la visita actual
      // Sistema de fidelización (racha semanal + logros). Visible en Ajustes
      // solo a partir de LOYALTY_REVEAL_VISITS visitas (ver loyaltyUnlocked):
      // antes de eso no existe ningún control de personalización manual —
      // un logro desbloqueado es la única forma de cambiar tema/identificador
      // de liga/botón central, así que la sección hace doble función de
      // "trofeos" y de "ajustes de apariencia" progresivos.
      var streakCount = ref(0);
      var unlockedMilestones = ref([]);
      var recentWeeks = ref([]); // últimas 6 semanas, para el trail visual de la racha
      var milestones = MILESTONES;
      var milestonesEnabledMap = reactive({}); // {id: bool}, del admin (config/milestones)
      var loyaltyUnlocked = computed(function () { return visitCount.value >= LOYALTY_REVEAL_VISITS; });
      // Un logro ya desbloqueado se sigue mostrando aunque el admin lo
      // desactive después (es una recompensa ganada); uno todavía no
      // conseguido desaparece de la lista si está desactivado.
      var visibleMilestones = computed(function () {
        return milestones.filter(function (m) {
          if (unlockedMilestones.value.indexOf(m.id) !== -1) return true;
          return milestonesEnabledMap[m.id] !== false;
        });
      });
      function isMilestoneUnlocked(id) { return unlockedMilestones.value.indexOf(id) !== -1; }
      function isMilestoneActive(m) {
        if (m.kind === "theme") return themeId.value === m.value;
        if (m.kind === "tagStyle") return tagStyle.value === m.value;
        if (m.kind === "fabStyle") return fabStyle.value === m.value;
        return false;
      }
      /** Un logro desbloqueado no solo se enseña: aplicarlo es la forma en
       *  que el usuario cambia tema/identificador/botón central ahora que
       *  esos controles ya no están sueltos en Ajustes. */
      function applyMilestoneReward(m) {
        if (m.kind === "theme") setTheme(m.value);
        else if (m.kind === "tagStyle") setTagStyle(m.value);
        else if (m.kind === "fabStyle") setFabStyle(m.value);
      }
      /** Modal de "logro desbloqueado" (mismo lenguaje visual que el aviso de
       *  éxito, ver .alert-modal--success en estilos.css, pero con dos
       *  botones porque aquí sí hay una acción real que ofrecer: aplicar la
       *  recompensa ahora mismo o dejarlo para más tarde desde Ajustes). */
      var rewardModalOpen = ref(false);
      var rewardModalData = ref(null);
      var rewardRevealed = ref(false); // igual que successRevealed, pero para este modal aparte
      function openRewardModal(m) {
        rewardModalData.value = m;
        rewardModalOpen.value = true;
        rewardRevealed.value = false;
        setTimeout(function () { rewardRevealed.value = true; }, 1150);
      }
      function closeRewardModal() { rewardModalOpen.value = false; }
      function applyRewardFromModal() {
        if (rewardModalData.value) applyMilestoneReward(rewardModalData.value);
        closeRewardModal();
      }

      // ---- Instal·lació com a app (PWA) ----
      // Android/Chrome/Edge/desktop: el navegador ofereix un event real
      // "beforeinstallprompt" que capturem i deixem "congelat" fins que
      // l'usuari toca el nostre botó — llavors sí, es mostra el diàleg
      // NATIU del navegador (no és cap modal nostre).
      // iOS (Safari i qualsevol altre navegador, tots són WebKit): aquest
      // event no existeix mai, així que l'únic que podem fer és ensenyar
      // els 3 passos manuals en un modal propi.
      var isIOS = isIOSDevice();
      var appInstalled = ref(isStandaloneDisplay());
      var androidInstallAvailable = ref(false);
      var installBannerDismissed = ref(!!localStorage.getItem(INSTALL_DISMISS_KEY));
      var iosInstallModalOpen = ref(false);
      var deferredInstallEvent = null; // no reactivo a propósito: es el objeto Event nativo, no un dato de la UI

      window.addEventListener("beforeinstallprompt", function (e) {
        e.preventDefault();
        deferredInstallEvent = e;
        androidInstallAvailable.value = true;
      });
      window.addEventListener("appinstalled", function () {
        appInstalled.value = true;
        androidInstallAvailable.value = false;
        deferredInstallEvent = null;
        try { localStorage.setItem(INSTALL_DISMISS_KEY, "1"); } catch (e) {}
      });

      // Banner discret a la classificació: només Android/desktop (a iOS mai
      // hi ha "androidInstallAvailable", així que aquí mai apareix — allà
      // només s'ofereix des d'Ajustos, sense insistir, tal com es va decidir).
      var canShowInstallBanner = computed(function () {
        return !appInstalled.value && !installBannerDismissed.value && androidInstallAvailable.value && visitCount.value >= INSTALL_BANNER_MIN_VISITS;
      });
      // Entrada a Ajustos: sempre disponible per a qui la vulgui trobar,
      // tant si ha descartat el banner com si és iOS (on no hi ha banner).
      var showInstallSettingsRow = computed(function () {
        return !appInstalled.value && (androidInstallAvailable.value || isIOS);
      });
      function dismissInstallBanner() {
        installBannerDismissed.value = true;
        try { localStorage.setItem(INSTALL_DISMISS_KEY, "1"); } catch (e) {}
      }
      function installApp() {
        if (deferredInstallEvent) {
          var evt = deferredInstallEvent;
          deferredInstallEvent = null;
          androidInstallAvailable.value = false;
          evt.prompt();
          evt.userChoice.then(function (choice) {
            if (!choice || choice.outcome !== "accepted") dismissInstallBanner();
          }).catch(function () {});
          return;
        }
        if (isIOS) { iosInstallModalOpen.value = true; }
      }
      function closeIosInstallModal() { iosInstallModalOpen.value = false; }

      var TAG_STYLE_LABEL = {
        es: { letters: "Letras", numbers: "Números", symbols: "Símbolos" },
        cat: { letters: "Lletres", numbers: "Números", symbols: "Símbols" }
      };
      var FAB_STYLE_LABEL = {
        es: { glass: "Vidrio esmerilado", water: "Agua en movimiento", tint: "Desenfoque con tinte" },
        cat: { glass: "Vidre esmerilat", water: "Aigua en moviment", tint: "Desenfocament amb tint" }
      };
      function milestoneRewardLabel(m) {
        if (m.kind === "theme") {
          var th = THEMES.filter(function (th2) { return th2.id === m.value; })[0];
          return "Tema " + (th ? th.label : m.value);
        }
        if (m.kind === "tagStyle") return (TAG_STYLE_LABEL[lang.value] || TAG_STYLE_LABEL.es)[m.value] || m.value;
        if (m.kind === "fabStyle") return (FAB_STYLE_LABEL[lang.value] || FAB_STYLE_LABEL.es)[m.value] || m.value;
        return m.value;
      }
      function milestoneProgressLabel(m) {
        var isCat = lang.value === "cat";
        if (m.type === "streak") return m.threshold + (isCat ? " setmanes seguides" : " semanas seguidas");
        return m.threshold + (isCat ? " visites" : " visitas");
      }
      function milestoneCurrentProgress(m) {
        return m.type === "streak" ? streakCount.value : visitCount.value;
      }
      function milestoneProgressFraction(m) {
        return Math.max(0, Math.min(1, milestoneCurrentProgress(m) / m.threshold));
      }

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

        // Antes de checkMilestones() (que ya deja actualizado UNLOCKS_KEY):
        // así "previouslyUnlockedIds" es de verdad el estado ANTERIOR
        // persistido, no unlockedMilestones.value (ese ref empieza vacío en
        // cada carga de página, nada que ver con lo ya ganado en sesiones
        // anteriores) — comparar contra el ref haría que CADA logro ya
        // desbloqueado pareciera "nuevo" en cada recarga.
        var previouslyUnlockedIds = [];
        try { previouslyUnlockedIds = JSON.parse(localStorage.getItem(UNLOCKS_KEY) || "[]"); } catch (e) {}
        var milestoneState = checkMilestones(data.daily, total, milestonesEnabledMap);
        streakCount.value = milestoneState.streak;
        unlockedMilestones.value = milestoneState.unlocked;
        var newlyUnlockedIds = milestoneState.unlocked.filter(function (id) { return previouslyUnlockedIds.indexOf(id) === -1; });
        if (newlyUnlockedIds.length) {
          // Si se desbloquea más de uno a la vez (racha larga tras mucho sin
          // abrir la app), se enseña solo el primero — el resto se ven igual
          // en Ajustes, no hace falta encadenar varios modales seguidos.
          var newlyUnlockedM = MILESTONES.filter(function (m) { return m.id === newlyUnlockedIds[0]; })[0];
          if (newlyUnlockedM) openRewardModal(newlyUnlockedM);
        }
        recentWeeks.value = recentWeeksPresence(data.daily, 6);
        // El push a Firestore NO se hace aquí — se dispara desde onMounted()
        // después de que pullLatestFromCloudOnLoad() haya terminado de
        // comprobar la nube. Si se hiciera aquí (como antes), esta subida
        // —que solo refleja lo que había en local antes de comprobar nada—
        // podía llegar ANTES que la lectura de pullLatestFromCloudOnLoad()
        // y sobrescribir en Firestore (merge, pero un array se sustituye
        // entero) cambios más recientes hechos desde otro dispositivo,
        // justo antes de que esta misma carga los fuera a recuperar.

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
      watch(activeTab, function (v) { trackTabView(v); if (v === "settings") markEscudoBadgeSeen(); });

      /** Valida y aplica un objeto de preferencias (misma forma que guarda
       *  savePrefs() en PREFS_KEY) a los refs correspondientes. Extraído de
       *  loadPrefs() para poder reutilizar exactamente la misma validación
       *  cuando restoreFromEmailIfAny() restaura las preferencias que ya
       *  tenía guardadas el usuario en Firestore desde otro dispositivo. */
      function applyPrefsObject(p) {
        if (!p) return;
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
      /** Solo la parte local de savePrefs() (sin push a Firestore) — la usa
       *  restoreFromEmailIfAny() para persistir las preferencias restauradas
       *  ANTES del push final, igual que persistUserLocal() con el perfil. */
      function persistPrefsLocal() {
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
      }
      function loadPrefs() {
        try {
          var raw = localStorage.getItem(PREFS_KEY);
          if (raw) applyPrefsObject(JSON.parse(raw));
        } catch (e) {}
        applyTheme(themeId.value, mode.value);
        applyFontPrefs();
      }
      /** Solo para un usuario totalmente nuevo (sin newfutbolcat_prefs
       *  guardado aún): mientras tanto ya se ha aplicado el valor por
       *  defecto "de fábrica" (los ref() de arriba), pero si el admin ha
       *  configurado otros valores por defecto desde el panel de admin
       *  (guardados en config/appDefaults de Firestore), los usamos en su
       *  lugar. No bloquea el arranque: se aplica en cuanto llega, sin
       *  esperar a esta respuesta para pintar la pantalla inicial.
       *
       *  firestore-sync.js se carga como <script type="module">, que el
       *  navegador difiere y ejecuta DESPUÉS de este <script> normal — así
       *  que en el onMounted() de arranque, window.NouFutbolCATSync todavía
       *  puede no existir. Se espera con un poll corto en vez de asumir que
       *  ya está listo. */
      function whenSyncReady(cb) {
        if (window.NouFutbolCATSync) { cb(window.NouFutbolCATSync); return; }
        var tries = 0;
        var t = setInterval(function () {
          tries++;
          if (window.NouFutbolCATSync) { clearInterval(t); cb(window.NouFutbolCATSync); }
          else if (tries > 100) { clearInterval(t); cb(null); } // ~5s: se rinde
        }, 50);
      }
      function applyRemoteDefaultsIfNew() {
        if (localStorage.getItem(PREFS_KEY)) return;
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.fetchAppDefaults !== "function") return;
          if (localStorage.getItem(PREFS_KEY)) return; // pudo cambiar mientras esperábamos el módulo
          sync.fetchAppDefaults().then(function (d) {
            if (!d || localStorage.getItem(PREFS_KEY)) return; // pudo cambiar mientras esperábamos
            if (THEMES.some(function (th) { return th.id === d.themeId; })) themeId.value = d.themeId;
            var validModes = { day: true, evening: true, night: true };
            if (validModes[d.mode]) mode.value = d.mode;
            if (FONT_FAMILIES.some(function (f) { return f.id === d.fontFamilyId; })) fontFamilyId.value = d.fontFamilyId;
            if (FONT_SIZES.some(function (s) { return s.id === d.fontSizeId; })) fontSizeId.value = d.fontSizeId;
            if (d.navStyle === "pill" || d.navStyle === "notch") navStyle.value = d.navStyle;
            if (d.fabStyle === "glass" || d.fabStyle === "water" || d.fabStyle === "tint") fabStyle.value = d.fabStyle;
            if (d.tagStyle === "letters" || d.tagStyle === "numbers" || d.tagStyle === "symbols") tagStyle.value = d.tagStyle;
            if (d.lang === "es" || d.lang === "cat") setLang(d.lang);
            savePrefs();
          }).catch(function () {});
        });
      }
      /** Logros que el admin haya desactivado desde config/milestones. Se
       *  pide en cuanto arranca la app, en paralelo a todo lo demás — no
       *  bloquea nada. Aviso: como es asíncrono, la primera visita de cada
       *  sesión casi siempre ejecuta checkMilestones() ANTES de que esto
       *  responda, así que un logro recién desactivado por el admin puede
       *  tardar una visita más en dejar de poder desbloquearse — aceptable
       *  para una palanca de producto no crítica. */
      function loadMilestonesEnabledConfig() {
        whenSyncReady(function (sync) {
          // "typeof ... !== 'function'" además de "!sync.ENABLED": si el
          // firestore-sync.js desplegado es una versión anterior a esta
          // función (desfase entre archivos subidos), sync existe pero no
          // trae este método — llamarlo a pelo lanzaría un TypeError sin
          // capturar y rompería la consola sin motivo real.
          if (!sync || !sync.ENABLED || typeof sync.fetchMilestonesConfig !== "function") return;
          sync.fetchMilestonesConfig().then(function (cfg) {
            if (!cfg) return;
            milestones.forEach(function (m) { if (typeof cfg[m.id] === "boolean") milestonesEnabledMap[m.id] = cfg[m.id]; });
          }).catch(function () {});
        });
      }
      /** Retoques de color guardados desde el editor de temas del admin
       *  (config/themeOverrides). Se piden en cuanto arranca la app y, en
       *  cuanto llegan, se reaplica applyTheme() para la combinación actual
       *  — así un cambio del admin se ve sin que el usuario tenga que hacer
       *  nada, sin publicar ningún código nuevo. */
      function loadThemeOverrides() {
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.fetchThemeOverrides !== "function") return;
          sync.fetchThemeOverrides().then(function (data) {
            if (!data) return;
            themeOverridesData = data;
            applyTheme(themeId.value, mode.value);
          }).catch(function () {});
        });
      }
      /** Estilo de la tabla de Classificació (config/standingsLayout, editor
       *  del panel de admin) — igual que loadThemeOverrides: se pide en
       *  cuanto arranca la app y se aplica en cuanto llega, así un cambio
       *  del admin se ve para todo el mundo sin publicar código nuevo. */
      function loadStandingsLayoutConfig() {
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.fetchStandingsLayoutConfig !== "function") return;
          sync.fetchStandingsLayoutConfig().then(function (data) {
            if (!data) return;
            if (data.style === "block" || data.style === "gapped") standingsStyle.value = data.style;
            if (typeof data.gap === "number" && data.gap >= 0 && data.gap <= 20) standingsGap.value = data.gap;
          }).catch(function () {});
        });
      }
      /** Texturas por zona de la Classificació (config/standingsTexture,
       *  mismo bloque del panel de admin que standingsLayout) — igual patrón
       *  que loadStandingsLayoutConfig: se pide al arrancar y se aplica en
       *  cuanto llega. */
      function loadStandingsTextureConfig() {
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.fetchStandingsTextureConfig !== "function") return;
          sync.fetchStandingsTextureConfig().then(function (data) {
            if (!data) return;
            ["podium", "mid", "danger"].forEach(function (zone) {
              var z = data[zone];
              if (!z || typeof z !== "object") return;
              if (z.texture === "default" || z.texture === "none" || STANDINGS_TEXTURE_IDS.indexOf(z.texture) !== -1) {
                standingsTexture[zone].texture = z.texture;
              }
              if (typeof z.opacity === "number" && z.opacity >= 0 && z.opacity <= 1) standingsTexture[zone].opacity = z.opacity;
              if (typeof z.size === "number" && z.size > 0) standingsTexture[zone].size = z.size;
            });
          }).catch(function () {});
        });
      }
      var FAV_CARD_STYLE_IDS = ["1", "3", "4", "5"];
      /** Diseño de la card del favorito (config/favCardStyle) — mismo patrón
       *  que loadStandingsTextureConfig. */
      function loadFavCardStyleConfig() {
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.fetchFavCardStyleConfig !== "function") return;
          sync.fetchFavCardStyleConfig().then(function (data) {
            if (!data) return;
            if (FAV_CARD_STYLE_IDS.indexOf(data.style) !== -1) favCardStyle.value = data.style;
            if (typeof data.crestScale === "number" && data.crestScale >= .5 && data.crestScale <= 2) favCardCrestScale.value = data.crestScale;
            if (typeof data.floatLift === "number" && data.floatLift >= 8 && data.floatLift <= 70) favCardFloatLift.value = data.floatLift;
            if (typeof data.floatLeft === "number" && data.floatLeft >= 0 && data.floatLeft <= 60) favCardFloatLeft.value = data.floatLeft;
          }).catch(function () {});
        });
      }
      /** Escudos corregidos a mano (config/escudoOverrides — ver
       *  overrideEscudoFor). Igual que loadThemeOverrides: se pide en cuanto
       *  arranca la app y, en cuanto llega, se reaplica a los datos ya
       *  cargados (sin volver a pedir nada a la FCF) y se reevalúa si hay que
       *  ofrecer el buscador al usuario para su propio equipo favorito. */
      function loadEscudoOverrides() {
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.fetchEscudoOverrides !== "function") return;
          sync.fetchEscudoOverrides().then(function (data) {
            escudoOverridesData = data || {};
            backfillMissingEscudos();
            refreshLeagueFavoriteEscudos();
            checkFavoriteEscudoMissing();
          }).catch(function () {});
        });
      }
      function savePrefs() {
        persistPrefsLocal();
        applyTheme(themeId.value, mode.value);
        applyFontPrefs();
        syncToFirestore();
      }
      /** Cambia la tipografía de toda la app (independiente del tema/acento). */
      function applyFontPrefs() {
        var fam = FONT_FAMILIES.filter(function (f) { return f.id === fontFamilyId.value; })[0] || FONT_FAMILIES[0];
        var size = FONT_SIZES.filter(function (s) { return s.id === fontSizeId.value; })[0] || FONT_SIZES[1];
        document.documentElement.style.setProperty("--font-family", fam.stack);
        document.documentElement.style.setProperty("--font-scale", size.scale);
      }
      function setFabStyle(style) {
        fabStyle.value = style;
        savePrefs();
      }
      function setTagStyle(style) {
        tagStyle.value = style;
        savePrefs();
      }
      /** Cambia el acento (tema). El modo claro/oscuro no se toca — son ejes
       *  independientes, como pidió el usuario. */
      function setTheme(id) {
        var th = null;
        for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) { th = THEMES[i]; break; }
        if (!th) return;
        themeId.value = id;
        savePrefs();
      }
      function toggleLeaguesAccordion() { leaguesAccordionOpen.value = !leaguesAccordionOpen.value; }
      /** "Añadir liga" es un modal (no un acordeón): más claro que desplegar
       *  4 selects dentro de la propia lista de ajustes. */
      function openAddLeagueModal() {
        error.value = null;
        addLeagueFieldOpen.value = null;
        addLeagueTab.value = "league";
        clubSearchQuery.value = ""; clubSearchResults.value = []; clubSearchError.value = false; clubSearchSearched.value = false;
        addLeagueOpen.value = true;
      }
      function closeAddLeagueModal() {
        addLeagueOpen.value = false;
        addLeagueFieldOpen.value = null;
      }
      function toggleAddLeagueField(field) {
        addLeagueFieldOpen.value = addLeagueFieldOpen.value === field ? null : field;
      }
      function setAddLeagueTab(tab) {
        addLeagueTab.value = tab;
        addLeagueFieldOpen.value = null;
      }
      // Búsqueda de clubs "mientras escribes": 350ms de espera tras la
      // última tecla (evita disparar una petición por cada letra) y un
      // contador de petición para descartar respuestas que lleguen tarde si
      // el usuario ya ha seguido escribiendo — sin esto, una respuesta vieja
      // podía "resucitar" y pisar los resultados de una búsqueda más nueva.
      var _clubSearchDebounceTimer = null;
      var _clubSearchReqId = 0;
      function onClubSearchInput() {
        clearTimeout(_clubSearchDebounceTimer);
        var q = clubSearchQuery.value.trim();
        clubSearchError.value = false;
        if (q.length < 2) {
          _clubSearchReqId++; // invalida cualquier búsqueda en curso
          clubSearchResults.value = [];
          clubSearchLoading.value = false;
          clubSearchSearched.value = false;
          return;
        }
        clubSearchLoading.value = true;
        _clubSearchDebounceTimer = setTimeout(function () {
          var reqId = ++_clubSearchReqId;
          searchClubs(q, temporadas.value.length ? temporadas.value[0].value : "").then(function (results) {
            if (reqId !== _clubSearchReqId) return;
            clubSearchResults.value = results;
            clubSearchSearched.value = true;
          }).catch(function () {
            if (reqId !== _clubSearchReqId) return;
            clubSearchError.value = true;
          }).then(function () {
            if (reqId === _clubSearchReqId) clubSearchLoading.value = false;
          });
        }, 350);
      }
      /** El usuario elige un club de los resultados: cierra "Afegir lliga" y
       *  abre el modal "Equips del club" para ese club — exactamente el
       *  mismo flujo que el enlace "?club=" de admin (ver
       *  openClubTeamsModalFor), así que a partir de aquí ya tiene su propia
       *  resolución progresiva, caché compartida y "añadir equipo → liga +
       *  favorito" (addTeamFromClub). */
      function selectClubFromSearch(club) {
        if (!club || !club.id) return;
        closeAddLeagueModal();
        openClubTeamsModalFor(club.id);
      }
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
          favoritas.value = (data.favoritas || []).map(function (f) {
            if (!f.alias) f.alias = "";
            if (!f.favTeam) f.favTeam = "";
            if (!f.favTeamEscudo) f.favTeamEscudo = "";
            return f;
          });
          // Migración desde el antiguo "equipo favorito" único y global
          // (versiones anteriores de la app, antes de que fuera por liga):
          // si queda guardado y la primera liga todavía no tiene uno propio,
          // se traslada ahí una sola vez.
          if ((data.favoriteTeam || data.favoriteTeamEscudo) && favoritas.value[0] && !favoritas.value[0].favTeam) {
            favoritas.value[0].favTeam = data.favoriteTeam || "";
            favoritas.value[0].favTeamEscudo = data.favoriteTeamEscudo || "";
          }
          return !!(data.favoritas && data.favoritas.length);
        } catch (e) { return false; }
      }
      /** Solo la parte local de saveUser() (sin subir nada a Firestore).
       *  La usa restoreFromEmailIfAny() para poder guardar el email escrito
       *  —necesario para que pullUserData() sepa a qué docId mirar— sin
       *  arriesgarse a que un push automático con favoritas todavía vacío
       *  sobrescriba en Firestore las ligas que estamos a punto de
       *  comprobar/restaurar. */
      function persistUserLocal() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          email: email.value.trim(),
          userName: (userName.value || "").trim(),
          avatarUrl: avatarUrl.value || "",
          favoritas: favoritas.value
        }));
      }
      function saveUser() {
        persistUserLocal();
        syncToFirestore();
      }
      /** Sube a Firestore lo que acabamos de guardar en local, sin bloquear
       *  ni romper nada si Firestore no está disponible (sin conexión, aún
       *  no activado, reglas no desplegadas...): local siempre manda, esto es
       *  solo una copia de seguridad/sincronización en segundo plano.
       *  whenSyncReady espera a que firestore-sync.js (módulo diferido) haya
       *  terminado de cargar — llamado desde trackVisit() en el arranque,
       *  window.NouFutbolCATSync casi seguro todavía no existe.
       *
       *  Antes esto se llamaba en CADA visita, tuviera el usuario algo
       *  guardado o no: cualquiera que abriera la app (un navegador nuevo,
       *  una ventana de incógnito, un dispositivo de prueba) generaba de
       *  inmediato su propio users/{deviceId} vacío en Firestore — sin
       *  ningún dato real, solo "ruido" que inflaba el número de usuarios en
       *  el panel de admin. Ahora, si no hay NADA todavía que merezca la
       *  pena guardar (ni email, ni nombre, ni foto, ni ninguna liga), no se
       *  sube nada — ni siquiera se llega a iniciar sesión anónima. En
       *  cuanto el usuario hace algo de verdad (añade una liga, pone su
       *  nombre...), esta misma función ya sí sube y crea su único
       *  documento, de ahí en adelante. */
      function syncToFirestore() {
        var hasMeaningfulData = !!(
          email.value.trim() || (userName.value || "").trim() || avatarUrl.value || favoritas.value.length
        );
        if (!hasMeaningfulData) {
          syncStatus.state = "disabled";
          syncStatus.message = "";
          syncStatus.at = Date.now();
          return;
        }
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.pushUserData !== "function") {
            syncStatus.state = "disabled";
            syncStatus.message = "";
            syncStatus.at = Date.now();
            return;
          }
          sync.pushUserData().then(function () {
            syncStatus.state = "ok";
            syncStatus.message = "";
            syncStatus.at = Date.now();
          }).catch(function (e) {
            console.warn("Firestore sync falló (se sigue usando local):", e);
            syncStatus.state = "error";
            syncStatus.message = (e && (e.code || e.message)) || String(e);
            syncStatus.at = Date.now();
          });
        });
      }
      /** Apunta la liga recién añadida en el registro compartido leagues/
       *  (ver registerFollowedLeague en firestore-sync.js) para que el panel
       *  de admin sepa qué ligas escanear en busca de equipos sin escudo. No
       *  bloquea nada si falla: como con el resto de la sincronización, la
       *  app sigue funcionando en local aunque esto no llegue a guardarse.
       *  Desde hoy también deja constancia de QUIÉN la sigue (subcolección
       *  leagues/{key}/followers/{uid}, ver comentario en firestore-sync.js)
       *  — es lo que permite a unregisterFollowedLeague() saber si queda
       *  alguien más siguiéndola antes de borrarla. */
      var registeredLeagueKeysThisSession = {}; // evita reescribir el mismo doc en cada cambio de pestaña/jornada dentro de la misma sesión
      function registerFollowedLeague(league) {
        if (!league || !league.key || registeredLeagueKeysThisSession[league.key]) return;
        registeredLeagueKeysThisSession[league.key] = true;
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.registerFollowedLeague !== "function") return;
          sync.registerFollowedLeague(league).catch(function (e) {
            console.warn("No se ha podido registrar la liga (se sigue usando local):", e);
          });
        });
      }
      /** Contraparte de registerFollowedLeague(): se llama al borrar una liga
       *  de favoritas (ver confirmRemove). Borra la marca de "este usuario la
       *  sigue" y, si con eso ya no queda nadie más siguiéndola, da de baja
       *  leagues/{key} entero — así el panel de admin deja de escanearla en
       *  busca de escudos. No hace falta esperar respuesta ni bloquear nada:
       *  si falla (sin conexión, Firestore desactivado…), la liga se queda
       *  registrada de más, que es inofensivo, igual que el resto de esta
       *  sincronización en segundo plano. */
      function unregisterFollowedLeague(leagueKey) {
        if (!leagueKey) return;
        delete registeredLeagueKeysThisSession[leagueKey]; // si se vuelve a añadir en esta sesión, que se re-registre de verdad
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.unregisterFollowedLeague !== "function") return;
          sync.unregisterFollowedLeague(leagueKey).catch(function (e) {
            console.warn("No se ha podido dar de baja la liga del registro compartido:", e);
          });
        });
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

      // Memoizadas mientras están en curso: handleClubLinkFromUrl() puede
      // llamarlas EN PARALELO con la cadena normal de arranque (que ya las
      // llama por su cuenta) si el enlace "?club=" llega antes de que esa
      // cadena termine — sin esto, se disparaban dos fetches idénticos a la
      // vez en vez de compartir uno solo.
      var _temporadasInFlight = null;
      function loadTemporadas() {
        if (_temporadasInFlight) return _temporadasInFlight;
        _temporadasInFlight = fcfFetch("/temporadas").then(function (data) {
          temporadas.value = (data || []).filter(function (x) {
            return ALLOWED_SEASONS[String(x.value)];
          });
          if (temporadas.value.length && !selTemporada.value) {
            selTemporada.value = temporadas.value[0].value;
          }
        }).then(function () { _temporadasInFlight = null; }, function (e) { _temporadasInFlight = null; throw e; });
        return _temporadasInFlight;
      }
      var _disciplinasInFlight = null;
      function loadDisciplinas() {
        if (_disciplinasInFlight) return _disciplinasInFlight;
        _disciplinasInFlight = fcfFetch("/disciplines").then(function (data) {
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
        }).then(function () { _disciplinasInFlight = null; }, function (e) { _disciplinasInFlight = null; throw e; });
        return _disciplinasInFlight;
      }
      // Contadores para descartar respuestas que llegan tarde y ya no
      // corresponden a la temporada/disciplina/competición seleccionada
      // actualmente (p. ej. el usuario cambia dos veces seguidas antes de
      // que responda la primera petición): sin esto, una respuesta antigua
      // podía "resucitar" y pisar el resultado correcto de la más reciente.
      var competicionsReqId = 0;
      var gruposReqId = 0;

      function loadCompeticions() {
        competicions.value = []; grupos.value = []; selCompeticio.value = ""; selGrupo.value = "";
        competicionsLoadError.value = false; gruposLoadError.value = false;
        if (!selTemporada.value || !selDisciplina.value) return Promise.resolve();
        var reqId = ++competicionsReqId;
        competicionsLoading.value = true;
        return fcfFetch("/competicions?disciplinaId=" + selDisciplina.value + "&temporada=" + selTemporada.value)
          .then(function (data) {
            if (reqId !== competicionsReqId) return; // ya no es la selección actual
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
          .catch(function (e) {
            if (reqId !== competicionsReqId) return;
            console.error("[loadCompeticions] No se han podido cargar las competiciones:", e && e.message ? e.message : e);
            competicions.value = [];
            competicionsLoadError.value = true;
          })
          .then(function () { if (reqId === competicionsReqId) competicionsLoading.value = false; });
      }
      function loadGrupos() {
        grupos.value = []; selGrupo.value = ""; gruposLoadError.value = false;
        if (!selCompeticio.value) return Promise.resolve();
        var reqId = ++gruposReqId;
        gruposLoading.value = true;
        return fcfFetch("/grupos?competicioId=" + selCompeticio.value)
          .then(function (data) {
            if (reqId !== gruposReqId) return;
            grupos.value = data || [];
          })
          .catch(function (e) {
            if (reqId !== gruposReqId) return;
            console.error("[loadGrupos] No se han podido cargar los grupos de la competición " + selCompeticio.value + ":", e && e.message ? e.message : e);
            grupos.value = [];
            gruposLoadError.value = true;
          })
          .then(function () { if (reqId === gruposReqId) gruposLoading.value = false; });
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
          showAlert("error", t.value.invalidEmail); return;
        }
        if (!selTemporada.value || !selDisciplina.value || !selCompeticio.value || !selGrupo.value) {
          showAlert("error", t.value.required); return;
        }
        if (favoritas.value.length >= maxFavoritas.value) { showAlert("warning", t.value.maxFavorites.replace("{n}", maxFavoritas.value)); return; }
        var key = selTemporada.value + "-" + selCompeticio.value + "-" + selGrupo.value;
        for (var i = 0; i < favoritas.value.length; i++) {
          if (favoritas.value[i].key === key) { showAlert("warning", t.value.alreadyAdded); return; }
        }
        var newLeague = {
          key: key,
          alias: "",
          favTeam: "", favTeamEscudo: "",
          temporadaId: selTemporada.value, temporadaLabel: labelOf(temporadas.value, selTemporada.value),
          disciplinaId: selDisciplina.value, disciplinaLabel: labelOf(disciplinas.value, selDisciplina.value),
          competicioId: selCompeticio.value, competicioLabel: labelOf(competicions.value, selCompeticio.value),
          grupId: selGrupo.value, grupLabel: labelOf(grupos.value, selGrupo.value)
        };
        favoritas.value.push(newLeague);
        registerFollowedLeague(newLeague);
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
      /** Botón "Comparteix aquesta lliga": genera el enlace directamente a
       *  partir de los datos que ya tenemos (nada de escribir IDs a mano) y
       *  lo pone en manos del usuario del modo más fácil posible según el
       *  dispositivo — panel nativo de compartir en móvil (WhatsApp, etc.),
       *  o copiarlo al portapapeles en escritorio. Necesita Firestore (para
       *  el código corto, ver createShareLink), así que es asíncrono. */
      function shareLeague(league) {
        var payload = {
          temporadaId: league.temporadaId, temporadaLabel: league.temporadaLabel,
          disciplinaId: league.disciplinaId, disciplinaLabel: league.disciplinaLabel,
          competicioId: league.competicioId, competicioLabel: league.competicioLabel,
          grupId: league.grupId, grupLabel: league.grupLabel
        };
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.createShareLink !== "function") {
            showAlert("error", t.value.shareLinkError);
            return;
          }
          sync.createShareLink(payload).then(function (code) {
            var url = location.origin + location.pathname + "?j=" + code;
            if (navigator.share) {
              navigator.share({ title: t.value.appName, text: t.value.shareLeagueText, url: url }).catch(function () {});
              return;
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(url)
                .then(function () { showAlert("success", t.value.shareLinkCopied); })
                .catch(function () { showAlert("warning", url); });
            } else {
              showAlert("warning", url);
            }
          }).catch(function (e) {
            console.error("[shareLeague] No se pudo crear el enlace corto:", e);
            showAlert("error", t.value.shareLinkError);
          });
        });
      }
      /** Si la URL trae "?j=CÓDIGO", añade esa liga automáticamente (mismo
       *  camino que addFavorite, pero sin pasar por los desplegables de
       *  temporada/disciplina/competició/grup) — así un enlace compartido
       *  desde otro usuario deja la liga lista sin que quien lo abre tenga
       *  que tocar nada. joinedLeagueViaLink evita que closeWelcomeModal
       *  reabra encima el modal de "Afegir lliga" cuando ya no hace falta.
       *  Devuelve una promesa (resuelta ya mismo si no hay "?j=" en la URL)
       *  porque ahora resolver el código requiere una consulta a Firestore
       *  — el onMounted() de arranque espera a que termine antes de decidir
       *  si toca abrir el modal de bienvenida, igual que antes. */
      var joinedLeagueViaLink = false;
      function handleJoinFromLink() {
        var params = new URLSearchParams(location.search);
        var code = params.get("j");
        if (!code) return Promise.resolve();
        // Se limpia siempre, tanto si sale bien como si no: recargar la
        // página no debe volver a intentarlo ni dejar el parámetro visible.
        history.replaceState(null, "", location.pathname);
        return new Promise(function (resolve) {
          whenSyncReady(function (sync) {
            if (!sync || !sync.ENABLED || typeof sync.resolveShareLink !== "function") { resolve(); return; }
            sync.resolveShareLink(code).then(function (payload) {
              if (!payload || !payload.temporadaId || !payload.competicioId || !payload.grupId) { resolve(); return; }
              var key = payload.temporadaId + "-" + payload.competicioId + "-" + payload.grupId;
              for (var i = 0; i < favoritas.value.length; i++) {
                if (favoritas.value[i].key === key) { activeLeagueIdx.value = i; resolve(); return; }
              }
              if (favoritas.value.length >= maxFavoritas.value) { showAlert("warning", t.value.maxFavorites.replace("{n}", maxFavoritas.value)); resolve(); return; }
              var newLeague = {
                key: key, alias: "", favTeam: "", favTeamEscudo: "",
                temporadaId: payload.temporadaId, temporadaLabel: payload.temporadaLabel || "",
                disciplinaId: payload.disciplinaId || "", disciplinaLabel: payload.disciplinaLabel || "",
                competicioId: payload.competicioId, competicioLabel: payload.competicioLabel || "",
                grupId: payload.grupId, grupLabel: payload.grupLabel || ""
              };
              favoritas.value.push(newLeague);
              registerFollowedLeague(newLeague);
              saveUser();
              activeLeagueIdx.value = favoritas.value.length - 1;
              joinedLeagueViaLink = true;
              // Experiencia directa: nada de modal de alias de por medio —
              // el enlace deja la liga lista y muestra la clasificación
              // (loadLeagueData() se dispara más abajo, al final de
              // onMounted, para la liga activa que acabamos de fijar).
              activeTab.value = "standings";
              resolve();
            }).catch(function () { resolve(); });
          });
        });
      }
      /** Si la URL trae "?club=CODI", abre el modal "Equips del club" con la
       *  ficha de ese club (enlace generado desde admin, ver admin.html) —
       *  independiente de "?j=" (unirse a una liga concreta): aquí solo se
       *  MUESTRA la lista de equipos del club, la liga de cada uno se
       *  resuelve/añade solo cuando el usuario toca ese equipo en concreto
       *  (ver addTeamFromClub). No forma parte de la cadena de arranque que
       *  decide si abrir el modal de bienvenida — es una acción aparte, así
       *  que no se espera a que termine antes de continuar. */
      function handleClubLinkFromUrl() {
        var params = new URLSearchParams(location.search);
        var clubId = params.get("club");
        if (!clubId) return;
        history.replaceState(null, "", location.pathname);
        markAsCoordinator();
        openClubTeamsModalFor(clubId);
      }
      /** Igual que handleClubLinkFromUrl(), pero reutilizable desde
       *  cualquier sitio con un clubId ya conocido — la usa también el
       *  buscador de clubs por nombre dentro de "Afegir lliga" (ver
       *  selectClubFromSearch): a partir de aquí ambos caminos (enlace de
       *  admin o búsqueda propia del usuario) son exactamente el mismo
       *  flujo, con la misma caché compartida y resolución progresiva. */
      function openClubTeamsModalFor(clubId) {
        if (!clubId) return;
        clubTeamsModalOpen.value = true;
        clubTeamsLoading.value = true;
        clubTeamsLoadFailed.value = false;
        clubInfo.value = null;
        clubTeamsResolving.value = false;
        clubTeamsResolveProgress.done = 0; clubTeamsResolveProgress.total = 0;
        Object.keys(clubTeamsResolution).forEach(function (k) { delete clubTeamsResolution[k]; });

        // Antes de resolver nada en vivo (decenas de peticiones a fcf.cat,
        // varios segundos incluso optimizado), se consulta si YA hay un
        // resultado reciente guardado por otro usuario que abrió este mismo
        // enlace antes (Firestore clubTeamsCache/, ver firestore-sync.js) —
        // si lo hay, es una única lectura pública y la lista aparece de
        // verdad al instante, sin tocar fcf.cat para nada. Solo quien abre
        // un enlace de club por primera vez (o cuando la caché ya caducó)
        // paga el coste real, y de paso lo deja calentado para el resto.
        whenSyncReady(function (sync) {
          var cacheEnabled = sync && sync.ENABLED && typeof sync.fetchClubTeamsCache === "function";
          (cacheEnabled ? sync.fetchClubTeamsCache(clubId) : Promise.resolve(null)).then(function (cached) {
            var fresh = cached && Array.isArray(cached.teams) && cached.resolvedAt && (Date.now() - cached.resolvedAt) < CLUB_CACHE_MAX_AGE_MS;
            if (fresh) {
              clubInfo.value = {
                info: { NOMBRE: cached.clubName || "" },
                teams: cached.teams.map(function (tm) {
                  return { codequipo: tm.codequipo, nombre_equipo: tm.nombreEquipo, letra_equipo: tm.letraEquipo, categoria_nombre: tm.categoriaNombre };
                })
              };
              cached.teams.forEach(function (tm) { clubTeamsResolution[tm.codequipo] = tm.league || null; });
              clubTeamsLoading.value = false;
              return;
            }
            // fetchClubInfo() puede terminar ANTES que loadTemporadas() del
            // arranque normal (Promise.all más abajo en onMounted) — sin
            // este Promise.all, resolveAllClubTeams() podía arrancar con
            // temporadas.value todavía vacío. Llamarla aquí también es
            // segura y no duplica la petición de red aunque la cadena normal
            // de arranque la esté pidiendo a la vez (ver el comentario de
            // "memoizada" junto a su definición).
            Promise.all([
              fetchClubInfo(clubId),
              loadTemporadas()
            ]).then(function (results) {
              var data = results[0];
              clubInfo.value = data;
              if (data && data.teams && data.teams.length) {
                // La lista ya se muestra entera desde este instante (ver
                // clubVisibleTeams): esto solo controla el avisito de
                // "encara comprovant…" bajo la lista mientras siguen
                // llegando resultados, nunca bloquea lo que ya se ve.
                clubTeamsResolving.value = true;
                resolveAllClubTeams(clubId, data.teams, clubTeamsResolution, function (done, total) {
                  clubTeamsResolveProgress.done = done; clubTeamsResolveProgress.total = total;
                }).then(function () {
                  clubTeamsResolving.value = false;
                  if (cacheEnabled) {
                    sync.saveClubTeamsCache(clubId, {
                      clubName: (data.info && data.info.NOMBRE) || "",
                      resolvedAt: Date.now(),
                      teams: data.teams.map(function (tm) {
                        return {
                          codequipo: tm.codequipo, nombreEquipo: tm.nombre_equipo || "",
                          letraEquipo: tm.letra_equipo || "", categoriaNombre: tm.categoria_nombre || "",
                          league: clubTeamsResolution[tm.codequipo] || null
                        };
                      })
                    });
                  }
                });
              }
            }).catch(function (e) {
              console.error("[openClubTeamsModalFor] No se ha podido cargar el club " + clubId + ":", e && e.message ? e.message : e);
              clubTeamsLoadFailed.value = true;
            }).then(function () { clubTeamsLoading.value = false; });
          });
        });
      }
      function closeClubTeamsModal() { clubTeamsModalOpen.value = false; }
      /** Resuelve TODOS los equipos de un club a la vez a su liga real,
       *  usando la ficha propia de cada equipo — https://www.fcf.cat/api/
       *  clubs/{clubId}/team/{codequipo} — en vez de adivinar temporada/
       *  disciplina/competició por nombre y luego rastrear partidos como se
       *  hacía antes.
       *
       *  Por qué el cambio: con el sistema anterior (agrupar por categoria_
       *  nombre, buscar la competició por coincidencia de texto entre TODAS
       *  las de esa temporada+disciplina, y comprobar en qué grup aparecía
       *  cada codequipo dentro de /partidos) fallaba en la práctica siempre
       *  que el calendario de ESE grup en concreto aún no tenía ningún
       *  partido cargado en /partidos — visto con datos reales de un club de
       *  base (Castelldefels): categorías con 20-30 grups, la mayoría en 0
       *  partidos y solo un puñado con datos, así que el equipo bueno caía
       *  casi siempre en uno de los grups "vacíos" y quedaba marcado como
       *  "sin liga" aunque la inscripción fuera real.
       *
       *  La ficha de equipo, en cambio, da directamente su LISTADO de
       *  partidos (jugados Y programados, con NOMBRE_COMPETICION/CODGRUPO/
       *  GRUPO ya resueltos por la propia FCF) — no depende de que el
       *  calendario de un grup entero ya esté cargado, y no hay que adivinar
       *  ni filtrar nada por nombre. Un equipo sin ninguna liga asignada
       *  todavía simplemente no trae partidos de competició (solo, como
       *  mucho, amistosos de pretemporada con NOMBRE_COMPETICION null y
       *  CODGRUPO "0", que se descartan).
       *
       *  Si un equipo tiene partidos de más de un grup en su histórico (p.
       *  ej. temporada anterior + esta, o un reagrupamiento a mitad de
       *  temporada — visto con datos reales: mismo NOMBRE_COMPETICION, dos
       *  CODGRUPO distintos), se elige el grup cuyo ÚLTIMO partido (pasado o
       *  programado) es más reciente: es el que está en curso ahora mismo. */
      function resolveAllClubTeams(clubId, teams, resultsByCodequipo, onProgress) {
        // resultsByCodequipo es el objeto reactivo compartido con la UI
        // (clubTeamsResolution): se escribe DIRECTAMENTE ahí, equipo a
        // equipo, en cuanto cada uno se resuelve — así la lista del modal
        // puede mostrarse entera desde el primer instante e ir quitando (o
        // confirmando) equipos según llegan los resultados.
        var currentTemporada = temporadas.value[0] || null;

        // Límite de peticiones simultáneas contra el proxy: la Cloud
        // Function solo admite 10 instancias a la vez (maxInstances: 10 en
        // functions/index.js), COMPARTIDAS con el resto de usuarios de la
        // app en ese mismo momento — un club grande (30+ equipos) sin límite
        // disparaba decenas de peticiones de golpe, saturaba la función y
        // todo acababa en timeout o en respuestas vacías ("JSON.parse:
        // unexpected end of data"). Con un límite bajo tarda algo más para
        // clubes grandes, pero termina encontrando los datos de verdad.
        var FCF_CONCURRENCY = 4;
        var fcfActive = 0;
        var fcfQueue = [];
        function runFcfQueue() {
          if (fcfActive >= FCF_CONCURRENCY || !fcfQueue.length) return;
          fcfActive++;
          var job = fcfQueue.shift();
          job.fn().then(function (v) { fcfActive--; job.resolve(v); runFcfQueue(); }, function (e) { fcfActive--; job.reject(e); runFcfQueue(); });
        }
        function queuedFcfFetch(url) {
          return new Promise(function (resolve, reject) {
            fcfQueue.push({ fn: function () { return fcfFetch(url); }, resolve: resolve, reject: reject });
            runFcfQueue();
          });
        }

        function resolveTeam(team) {
          var target = "https://www.fcf.cat/api/clubs/" + encodeURIComponent(clubId) + "/team/" + encodeURIComponent(team.codequipo);
          return queuedFcfFetch(target).then(function (res) {
            var data = res && res.data;
            var matches = (data && data.matches) || [];
            // Solo partidos de liga de verdad — los amistosos/pretemporada
            // vienen con CODGRUPO "0" y NOMBRE_COMPETICION null.
            var real = matches.filter(function (m) { return m && m.NOMBRE_COMPETICION && m.CODGRUPO && String(m.CODGRUPO) !== "0"; });
            if (!real.length) {
              console.info("[resolveAllClubTeams][debug] equip " + team.codequipo + " (\"" + (team.nombre_equipo || "") + "\"): la fitxa no té encara cap partit de lliga (" + matches.length + " partits en total, cap amb competició assignada).");
              return null;
            }
            var byGrupo = {};
            real.forEach(function (m) {
              var g = String(m.CODGRUPO);
              if (!byGrupo[g]) byGrupo[g] = { grupId: g, grupLabel: m.GRUPO || "", competicioLabel: m.NOMBRE_COMPETICION, maxDate: m.COMIENZO1 || "", count: 0 };
              byGrupo[g].count++;
              if ((m.COMIENZO1 || "") > byGrupo[g].maxDate) byGrupo[g].maxDate = m.COMIENZO1;
            });
            var grupsFound = Object.keys(byGrupo).map(function (k) { return byGrupo[k]; });
            grupsFound.sort(function (a, b) { return b.maxDate.localeCompare(a.maxDate); });
            var chosen = grupsFound[0];
            if (grupsFound.length > 1) {
              console.info("[resolveAllClubTeams][debug] equip " + team.codequipo + " (\"" + (team.nombre_equipo || "") + "\"): tenía partidos de " + grupsFound.length + " grups distintos en su histórico —", grupsFound.map(function (g) { return g.grupLabel + " \"" + g.competicioLabel + "\" (" + g.count + " partits, último " + g.maxDate + ")"; }), "— se eligió el más reciente.");
            }
            console.info("[resolveAllClubTeams] equip " + team.codequipo + " (\"" + (team.nombre_equipo || "") + "\") -> " + chosen.grupLabel + " de \"" + chosen.competicioLabel + "\" (" + chosen.count + " partits, último " + chosen.maxDate + ")");
            var favTeamName = (data.info && data.info.NOMBRE_EQUIPO) || team.nombre_equipo || "";
            var favTeamEscudoFile = data.info && data.info.FICHERO;
            return {
              // No tenemos un competicioId real desde esta API (solo el
              // grupo) — se reutiliza el propio grupId ahí: no afecta a
              // nada funcional (partidos/clasificación solo usan grupId),
              // solo hace que la clave sea algo menos "bonita" que la del
              // selector manual de temporada/disciplina/competició/grup.
              key: (currentTemporada ? currentTemporada.value : "") + "-" + chosen.grupId + "-" + chosen.grupId,
              alias: "", favTeam: favTeamName, favTeamEscudo: favTeamEscudoFile ? escudoUrl(favTeamEscudoFile) : "",
              temporadaId: currentTemporada ? currentTemporada.value : "", temporadaLabel: currentTemporada ? currentTemporada.label : "",
              disciplinaId: "", disciplinaLabel: "",
              competicioId: chosen.grupId, competicioLabel: chosen.competicioLabel,
              grupId: chosen.grupId, grupLabel: chosen.grupLabel
            };
          }).catch(function (e) {
            console.warn("[resolveAllClubTeams][debug] fallo al pedir la fitxa de l'equip " + team.codequipo + ":", e && e.message ? e.message : e);
            return null;
          });
        }

        var doneCount = 0;
        if (onProgress) onProgress(0, teams.length);
        return Promise.all(teams.map(function (team) {
          return resolveTeam(team).then(function (result) {
            resultsByCodequipo[team.codequipo] = result;
            doneCount++;
            if (onProgress) onProgress(doneCount, teams.length);
          });
        })).then(function () { return resultsByCodequipo; });
      }
      /** Añade la liga (ya resuelta por resolveAllClubTeams) de un equipo
       *  del club a las ligas seguidas del usuario — de una en una, con su
       *  propio mensaje de confirmación, sin cerrar el modal para poder
       *  seguir añadiendo el resto. Como la resolución ya se hizo entera al
       *  abrir el modal, aquí no hace falta esperar a ninguna llamada de
       *  red: es prácticamente instantáneo. */
      function addTeamFromClub(team) {
        var displayName = (team.nombre_equipo || "") + (team.letra_equipo ? " " + team.letra_equipo : "");
        var newLeague = clubTeamsResolution[team.codequipo];
        if (!newLeague) {
          showAlert("error", t.value.clubTeamNotFound.replace("{team}", displayName));
          return;
        }
        for (var i = 0; i < favoritas.value.length; i++) {
          if (favoritas.value[i].key === newLeague.key) {
            clubTeamsAddedIds[team.codequipo] = "duplicate";
            showAlert("warning", t.value.clubTeamAlreadyAdded.replace("{team}", displayName));
            return;
          }
        }
        if (favoritas.value.length >= maxFavoritas.value) { showAlert("warning", t.value.maxFavorites.replace("{n}", maxFavoritas.value)); return; }
        favoritas.value.push(newLeague);
        registerFollowedLeague(newLeague);
        saveUser();
        // Igual que addFavorite() (el buscador "por liga" manual): sin esto
        // la liga se guardaba en favoritas (se veía bien en Ajustes) pero
        // nunca se activaba ni se cargaba ningún dato — un usuario nuevo que
        // añadía su primera liga aquí se quedaba con Classificació/Resultats/
        // Calendari/Golejadors vacíos para siempre, porque loadLeagueData()
        // no se llamaba nunca.
        activeLeagueIdx.value = favoritas.value.length - 1;
        activeTab.value = "standings";
        loadLeagueData();
        clubTeamsAddedIds[team.codequipo] = "added";
        var remaining = maxFavoritas.value - favoritas.value.length;
        if (remaining <= 0) showAlert("success", t.value.clubTeamAddedMax.replace("{team}", displayName).replace("{n}", maxFavoritas.value));
        else if (remaining === 1) showAlert("success", t.value.clubTeamAdded.replace("{team}", displayName).replace("{n}", remaining));
        else showAlert("success", t.value.clubTeamAddedPlural.replace("{team}", displayName).replace("{n}", remaining));
      }
      /** Modal que se abre justo tras añadir una liga, para ofrecer ponerle
       *  un alias sin tener que entrar luego a editarla a mano. El equipo
       *  favorito ya no se pide aquí: se elige cuando el usuario quiera,
       *  desde el apartado "Equipo favorito" de Ajustes. */
      function closeAliasModal(save) {
        if (save && aliasModalIdx.value != null) {
          var f = favoritas.value[aliasModalIdx.value];
          if (f) { f.alias = (aliasModalDraft.value || "").trim().slice(0, 30); saveUser(); }
        }
        aliasModalOpen.value = false;
      }

      function requestRemove(idx) { confirmDeleteIdx.value = idx; }
      function cancelRemove() { confirmDeleteIdx.value = null; }
      function confirmRemove() {
        var idx = confirmDeleteIdx.value;
        confirmDeleteIdx.value = null;
        if (idx == null) return;
        var removedKey = favoritas.value[idx] && favoritas.value[idx].key;
        favoritas.value.splice(idx, 1);
        if (removedKey) { delete teamDirectoryLeagues[removedKey]; rebuildTeamDirectory(); unregisterFollowedLeague(removedKey); }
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
        profilePromptActive.value = false; // abierto a mano desde Ajustes — maybeOfferProfilePrompt() lo vuelve a poner a true después de llamar a esto, si es el caso
      }
      function closeNameModal() { nameModalOpen.value = false; profilePromptActive.value = false; }
      /** Ofrece amablemente rellenar nombre/email a quien ya usa la app con
       *  regularidad (PROFILE_PROMPT_MIN_VISITS visitas) pero todavía no ha
       *  dejado ninguno de los dos — útil para el desarrollo de la app, nunca
       *  obligatorio. Mismo patrón de enfriamiento que el buscador de escudo
       *  (ESCUDO_REPROMPT_VISITS): si se cierra sin rellenar, no se vuelve a
       *  ofrecer hasta pasadas PROFILE_PROMPT_COOLDOWN_VISITS visitas más.
       *  Solo localStorage (como ESCUDO_DISMISS_KEY/INSTALL_DISMISS_KEY) — no
       *  hace falta sincronizarlo con Firestore, el peor caso de no hacerlo
       *  es que se vuelva a ofrecer una vez de más en un dispositivo nuevo. */
      function readProfilePromptState() {
        try { return JSON.parse(localStorage.getItem(PROFILE_PROMPT_KEY) || "null"); } catch (e) { return null; }
      }
      function maybeOfferProfilePrompt() {
        if (email.value || userName.value) return;
        if (visitCount.value < PROFILE_PROMPT_MIN_VISITS) return;
        var state = readProfilePromptState();
        if (state && state.lastOfferedVisit != null && visitCount.value - state.lastOfferedVisit < PROFILE_PROMPT_COOLDOWN_VISITS) return;
        try { localStorage.setItem(PROFILE_PROMPT_KEY, JSON.stringify({ lastOfferedVisit: visitCount.value })); } catch (e) {}
        openNameModal();
        profilePromptActive.value = true;
      }
      /** El panel de admin puede marcar a un usuario sin nombre/email (ver
       *  users/{uid}.adminInvitePending, botón "Convidar a registrar-se" en
       *  admin.html) para que se le ofrezca el mismo modal de perfil que
       *  maybeOfferProfilePrompt(), sin esperar a que llegue a las visitas
       *  mínimas. Solo se comprueba contra Firestore cuando hay algo que
       *  ADMIN pudiera haber visto de este usuario (favoritas o foto) —
       *  igual que hasMeaningfulData en syncToFirestore: si no hay nada,
       *  tampoco existe su documento en users/, así que ni merece la pena
       *  iniciar sesión anónima solo para comprobarlo. */
      function checkAdminInviteThenMaybePrompt() {
        if (email.value || userName.value) { maybeOfferProfilePrompt(); return; }
        if (!avatarUrl.value && !favoritas.value.length) { maybeOfferProfilePrompt(); return; }
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.pullAdminInvite !== "function") { maybeOfferProfilePrompt(); return; }
          sync.pullAdminInvite().then(function (invited) {
            if (invited) { openNameModal(); profilePromptActive.value = true; }
            else maybeOfferProfilePrompt();
          }).catch(function () { maybeOfferProfilePrompt(); });
        });
      }
      /** Modal de contacto: mensaje libre a admin, guardado en Firestore
       *  (messages/, ver sendMessageToAdmin en firestore-sync.js). A
       *  diferencia de saveUser()/syncToFirestore(), esto NO es un envío en
       *  segundo plano silencioso — es la acción completa que pide el
       *  usuario, así que si falla se le avisa de verdad (reutilizando
       *  error.value, igual que el resto de mensajes de esta app). */
      function openContactModal() { contactDraft.value = ""; contactModalOpen.value = true; }
      function closeContactModal() { if (!contactSending.value) contactModalOpen.value = false; }
      function sendContactMessage() {
        var text = (contactDraft.value || "").trim();
        if (!text) { showAlert("error", t.value.contactEmpty); return; }
        contactSending.value = true;
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.sendMessageToAdmin !== "function") {
            contactSending.value = false;
            showAlert("error", t.value.contactError);
            return;
          }
          sync.sendMessageToAdmin(text).then(function () {
            contactSending.value = false;
            contactModalOpen.value = false;
            contactDraft.value = "";
            showAlert("success", t.value.contactSent);
          }).catch(function (e) {
            console.error("[contacto] No se pudo enviar el mensaje:", e);
            contactSending.value = false;
            showAlert("error", t.value.contactError);
          });
        });
      }
      /** Botó "Demana més lligues" a Ajustos, visible quan l'usuari ja ha
       *  arribat al seu màxim actual — reutilitza sendMessageToAdmin() amb
       *  un text fixe i simpàtic (t.requestMoreLeaguesText), sense cap modal
       *  ni camp per escriure: és un sol clic. Es guarda a localStorage quan
       *  s'envia, junt amb el límit que hi havia en aquell moment
       *  (limitThen), perquè si el límit puja de veritat més tard (per
       *  visites, o perquè es converteix en coordinador) el botó torni a
       *  estar disponible en comptes de quedar-se "ja demanat" per sempre. */
      var leagueLimitRequestSending = ref(false);
      var leagueLimitRequestState = ref(readLeagueLimitRequestState());
      function readLeagueLimitRequestState() {
        try {
          var raw = localStorage.getItem(LEAGUE_LIMIT_REQUEST_KEY);
          return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
      }
      var leagueLimitRequestSent = computed(function () {
        return !!(leagueLimitRequestState.value && leagueLimitRequestState.value.limitThen >= maxFavoritas.value);
      });
      function requestMoreLeagues() {
        if (leagueLimitRequestSending.value || leagueLimitRequestSent.value) return;
        leagueLimitRequestSending.value = true;
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.sendMessageToAdmin !== "function") {
            leagueLimitRequestSending.value = false;
            showAlert("error", t.value.contactError);
            return;
          }
          sync.sendMessageToAdmin(t.value.requestMoreLeaguesText).then(function () {
            leagueLimitRequestSending.value = false;
            var state = { at: Date.now(), limitThen: maxFavoritas.value };
            leagueLimitRequestState.value = state;
            try { localStorage.setItem(LEAGUE_LIMIT_REQUEST_KEY, JSON.stringify(state)); } catch (e) {}
            showAlert("success", t.value.requestMoreLeaguesSentToast);
          }).catch(function (e) {
            console.error("[requestMoreLeagues] No s'ha pogut enviar:", e);
            leagueLimitRequestSending.value = false;
            showAlert("error", t.value.contactError);
          });
        });
      }
      /** Si el usuario acaba de escribir un email y este dispositivo no tiene
       *  ninguna liga (típico justo tras borrar datos del navegador o
       *  reinstalar la app), comprueba si ese email ya tenía datos guardados
       *  en Firestore de otra sesión/dispositivo y, si los hay, los
       *  restaura — así el email sirve de verdad para "recuperar mis
       *  datos", no solo como campo de perfil. Restauramos ligas y perfil
       *  (lo que el usuario echa en falta); racha/logros y preferencias
       *  visuales se quedan por dispositivo, como el resto de la app.
       *
       *  IMPORTANTE: aquí NO se debe llamar a saveUser() antes de intentar
       *  la restauración — saveUser() hace push (con favoritas todavía
       *  vacío en este momento) y, aunque es un merge, en Firestore un
       *  array de un merge se SUSTITUYE entero, así que ese push
       *  "de más" borraría justo las ligas que estamos a punto de
       *  comprobar. Por eso el llamante usa persistUserLocal() (sin push) y
       *  el push real se hace aquí UNA sola vez, después de resolver si
       *  había algo que restaurar o no. */
      function restoreFromEmailIfAny() {
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.pullUserData !== "function") {
            console.warn("[restoreFromEmailIfAny] Firestore sync no disponible (sync.ENABLED=" + (sync && sync.ENABLED) + "); no se puede comprobar si había datos previos.");
            saveUser();
            return;
          }
          if (favoritas.value.length) { saveUser(); return; } // pudo añadir una liga mientras tanto
          console.info("[restoreFromEmailIfAny] Comprobando si " + email.value + " tiene datos guardados en Firestore…");
          sync.pullUserData().then(function (data) {
            console.info("[restoreFromEmailIfAny] Resultado:", data ? "documento encontrado" : "no había ningún documento con ese email todavía", data);
            if (!data || favoritas.value.length) return;
            var restoredSomething = false;
            if (data.favoritas && data.favoritas.length) {
              favoritas.value = data.favoritas.map(function (f) {
                if (!f.alias) f.alias = "";
                if (!f.favTeam) f.favTeam = "";
                if (!f.favTeamEscudo) f.favTeamEscudo = "";
                return f;
              });
              addLeagueOpen.value = false;
              aliasModalOpen.value = false;
              restoredSomething = true;
            }
            if (data.profile && data.profile.userName && !userName.value) userName.value = data.profile.userName;
            if (data.profile && data.profile.avatarUrl && !avatarUrl.value) avatarUrl.value = data.profile.avatarUrl;
            // Preferencias visuales (tema, color, tipografía, estilo de barra
            // inferior/FAB/etiquetas de liga) e idioma: el usuario también las
            // echa en falta al identificarse en un dispositivo nuevo, así que
            // se restauran junto con las ligas, no solo el perfil.
            if (data.prefs) {
              applyPrefsObject(data.prefs);
              persistPrefsLocal();
              applyTheme(themeId.value, mode.value);
              applyFontPrefs();
              restoredSomething = true;
            }
            if (data.lang === "es" || data.lang === "cat") {
              lang.value = data.lang;
              localStorage.setItem("newfutbolcat_lang", data.lang);
            }
            if (restoredSomething) {
              console.info("[restoreFromEmailIfAny] Ligas/preferencias restauradas correctamente.");
              showAlert("success", t.value.restoredFromCloud);
            }
            // Las ligas se restauran (favoritas.value), pero eso solo rellena
            // la lista de Ajustes — sin esto, Classificació/Resultats/
            // Calendari se quedaban vacíos hasta que el usuario cambiaba de
            // liga a mano. activeLeagueIdx a 0 (la primera restaurada) y
            // cargamos sus datos de verdad.
            if (data.favoritas && data.favoritas.length) {
              activeLeagueIdx.value = 0;
              activeTab.value = "standings";
              loadLeagueData();
            }
          }).catch(function (e) {
            console.warn("[restoreFromEmailIfAny] No se pudo comprobar si había datos previos (revisa las reglas de seguridad de users/ en Firestore si esto pasa siempre):", e);
          }).then(function () {
            saveUser(); // sube el estado final (restaurado o no) — aquí sí es seguro
          });
        });
      }
      /** A diferencia de restoreFromEmailIfAny() (que solo actúa la primera
       *  vez, con favoritas local vacío), esta se llama en CADA arranque de
       *  la app si ya hay un email guardado — para que los cambios hechos
       *  desde OTRO dispositivo (cambiar de equipo, añadir una liga, la
       *  foto, el tema...) también se vean aquí sin tener que "recuperar
       *  cuenta" a mano cada vez. La nube manda: si hay un documento con
       *  datos, sustituye lo local por lo que haya en Firestore. Para un
       *  único usuario en varios dispositivos (el caso real de esta app,
       *  sin varias personas editando a la vez) esto es más simple y
       *  predecible que intentar fusionar cambios de los dos lados. */
      function pullLatestFromCloudOnLoad() {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value)) return Promise.resolve();
        return new Promise(function (resolve) {
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.pullUserData !== "function") { resolve(); return; }
          sync.pullUserData().then(function (data) {
            if (!data) return;
            var favoritasChanged = false;
            if (data.favoritas) {
              var restored = data.favoritas.map(function (f) {
                if (!f.alias) f.alias = "";
                if (!f.favTeam) f.favTeam = "";
                if (!f.favTeamEscudo) f.favTeamEscudo = "";
                return f;
              });
              if (JSON.stringify(restored) !== JSON.stringify(favoritas.value)) {
                favoritas.value = restored;
                favoritasChanged = true;
              }
            }
            if (data.profile) {
              if (data.profile.userName != null) userName.value = data.profile.userName;
              if (data.profile.avatarUrl != null) avatarUrl.value = data.profile.avatarUrl;
            }
            if (data.prefs) {
              applyPrefsObject(data.prefs);
              persistPrefsLocal();
              applyTheme(themeId.value, mode.value);
              applyFontPrefs();
            }
            if (data.lang === "es" || data.lang === "cat") {
              lang.value = data.lang;
              localStorage.setItem("newfutbolcat_lang", data.lang);
            }
            persistUserLocal();
            if (favoritasChanged) {
              if (activeLeagueIdx.value >= favoritas.value.length) activeLeagueIdx.value = 0;
              if (favoritas.value.length) loadLeagueData();
            }
          }).catch(function (e) {
            console.warn("[pullLatestFromCloudOnLoad] No se pudo comprobar cambios recientes en la nube:", e);
          }).then(function () { resolve(); });
        });
        });
      }
      /** Cierra el modal de bienvenida: el nombre y el email son opcionales,
       *  así que se guardan tal cual (vacíos o no) y abrimos "Añadir liga"
       *  para guiar al usuario hacia el siguiente paso. */
      function closeWelcomeModal() {
        welcomeModalOpen.value = false;
        userName.value = (userName.value || "").trim().slice(0, 24);
        email.value = (email.value || "").trim();
        var hadNoLeagues = !favoritas.value.length;
        var validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value);
        if (hadNoLeagues && validEmail && !joinedLeagueViaLink) {
          persistUserLocal();
          restoreFromEmailIfAny();
        } else {
          saveUser();
        }
        // Si vino por un enlace compartido, la liga ya está lista y la
        // clasificación ya se está mostrando (o cargando) — experiencia
        // directa, sin modal de alias de por medio. Solo si NO vino por
        // enlace y sigue sin ligas le abrimos "Afegir lliga" a mano.
        if (!joinedLeagueViaLink) {
          addLeagueOpen.value = true;
        }
      }
      function saveName() {
        var em = (emailDraft.value || "").trim();
        if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
          showAlert("error", t.value.invalidEmail);
          return;
        }
        var hadNoLeagues = !favoritas.value.length;
        userName.value = (nameDraft.value || "").trim().slice(0, 24);
        email.value = em;
        nameModalOpen.value = false;
        profilePromptActive.value = false;
        if (hadNoLeagues && em) {
          persistUserLocal();
          restoreFromEmailIfAny();
        } else {
          saveUser();
        }
      }

      function toggleLeagueMenu() { leagueMenuOpen.value = !leagueMenuOpen.value; scorerFilterOpen.value = false; }

      /** Busca el escudo de "teamName" dentro de UNA liga en concreto: si es
       *  la liga activa, primero en standings/partidos (recién cargados, más
       *  fiables que la caché); si no, en la caché del directorio de esa
       *  liga (teamDirectoryLeagues, ver loadTeamDirectory). Como último
       *  recurso, un escudo corregido a mano (config/escudoOverrides) sirve
       *  para cualquier liga, ya que va por nombre de equipo. */
      function findEscudoForTeamInLeague(league, teamName) {
        if (!league || !teamName) return null;
        // El override manda siempre que exista, ANTES de mirar el dato de la
        // FCF: un admin solo lo añade cuando ya sabe que la FCF va mal para
        // ese equipo — y "va mal" incluye un campo escudo NO vacío que
        // apunta a una imagen rota (visto de verdad con Cambrils/Prat: el
        // JSON trae un nombre de archivo, pero esa imagen da 404 en el
        // propio servidor de la FCF). Si se comprobara el override al final,
        // como antes, ese campo "no vacío pero roto" ganaría siempre y el
        // override nunca se llegaría a usar.
        var override = overrideEscudoFor(teamName);
        if (override) return override;
        if (activeLeague.value && league.key === activeLeague.value.key) {
          for (var i = 0; i < standings.value.length; i++) {
            if (teamNameMatches(standings.value[i].name, teamName)) {
              if (standings.value[i].escudo) return standings.value[i].escudo;
              break;
            }
          }
          var keys = Object.keys(partidos.value || {});
          for (var k = 0; k < keys.length; k++) {
            var arr = partidos.value[keys[k]] || [];
            for (var j = 0; j < arr.length; j++) {
              var m = arr[j];
              if (teamNameMatches(m.NOMBRE_CASA, teamName) && m.ESCUDO_CASA) return m.ESCUDO_CASA;
              if (teamNameMatches(m.NOMBRE_FUERA, teamName) && m.ESCUDO_FUERA) return m.ESCUDO_FUERA;
            }
          }
        }
        var list = teamDirectoryLeagues[league.key] || [];
        for (var n = 0; n < list.length; n++) {
          if (teamNameMatches(list[n].name, teamName) && list[n].escudo) return list[n].escudo;
        }
        return null;
      }
      /** Recalcula el escudo de cada liga con equipo favorito. Se llama tras
       *  cargar datos de la liga activa, tras indexar el directorio de otra
       *  liga, y tras guardar/editar un favorito — así cada liga acaba
       *  teniendo su propio escudo de fondo en cuanto hay datos suficientes
       *  para encontrarlo, sin esperar a que el usuario la visite. */
      function loadEscudoWatchList() {
        try { return JSON.parse(localStorage.getItem(ESCUDO_WATCH_KEY) || "{}"); } catch (e) { return {}; }
      }
      function saveEscudoWatchList(list) {
        try { localStorage.setItem(ESCUDO_WATCH_KEY, JSON.stringify(list)); } catch (e) {}
      }
      /** Además de recalcular el escudo de cada liga, lleva la cuenta de qué
       *  ligas tenían favorito sin escudo ("en observación"): si una de ellas
       *  consigue escudo (normalmente porque el admin lo ha añadido a mano en
       *  config/escudoOverrides), se enciende el aviso de Ajustes — ver
       *  escudoBadgeUnseen y markEscudoBadgeSeen. */
      function refreshLeagueFavoriteEscudos() {
        var watch = loadEscudoWatchList();
        var watchChanged = false;
        var justResolved = false;
        favoritas.value.forEach(function (league) {
          if (!league.favTeam) {
            if (league.favTeamEscudo) league.favTeamEscudo = "";
            if (watch[league.key]) { delete watch[league.key]; watchChanged = true; }
            return;
          }
          var found = findEscudoForTeamInLeague(league, league.favTeam);
          if (found && found !== league.favTeamEscudo) league.favTeamEscudo = found;
          if (league.favTeamEscudo) {
            if (watch[league.key]) { delete watch[league.key]; watchChanged = true; justResolved = true; }
          } else if (!watch[league.key]) {
            watch[league.key] = true; watchChanged = true;
          }
        });
        if (watchChanged) saveEscudoWatchList(watch);
        // Si ya está en Ajustes cuando se resuelve, se da por visto al
        // instante: si no, watch(activeTab, ...) solo marca "visto" al
        // CAMBIAR a esa pestaña, así que alguien que ya estuviera ahí viendo
        // Ajustes cuando se resuelve un escudo (o que abre la app
        // directamente en Ajustes) se encontraba el punto encendido sin
        // ninguna forma de que desapareciera sin salir y volver a entrar.
        if (justResolved && activeTab.value !== "settings") {
          escudoBadgeUnseen.value = true;
          try { localStorage.setItem(ESCUDO_BADGE_KEY, "1"); } catch (e) {}
        }
      }
      function markEscudoBadgeSeen() {
        if (!escudoBadgeUnseen.value) return;
        escudoBadgeUnseen.value = false;
        try { localStorage.removeItem(ESCUDO_BADGE_KEY); } catch (e) {}
      }
      watch([standings, teamDirectory], refreshLeagueFavoriteEscudos);

      function readEscudoDismissals() {
        try { return JSON.parse(localStorage.getItem(ESCUDO_DISMISS_KEY) || "{}"); } catch (e) { return {}; }
      }
      /** Buscador de escudo aparcado (ESCUDO_SEARCH_FEATURE_ENABLED = false):
       *  cuando se reactive, ofrece buscar el escudo del equipo favorito de
       *  la liga que se esté viendo en ese momento (activeLeague), ya que el
       *  favorito ahora es por liga en vez de un único valor global. */
      function checkFavoriteEscudoMissing() {
        if (!ESCUDO_SEARCH_FEATURE_ENABLED) { escudoSearchModalOpen.value = false; return; }
        var league = activeLeague.value;
        if (!league || !league.favTeam || league.favTeamEscudo || escudoOverridesData === null) {
          escudoSearchModalOpen.value = false;
          return;
        }
        var key = normalizeTeamName(league.favTeam);
        if (!key) return;
        var dismissedAt = readEscudoDismissals()[key];
        if (dismissedAt != null && visitCount.value - dismissedAt < ESCUDO_REPROMPT_VISITS) return;
        escudoSearchStep.value = "ask";
        escudoSearchModalOpen.value = true;
      }
      /** Paso "ask" → "Sí, buscar": lanza la búsqueda con el nombre del
       *  favorito de la liga activa. */
      function confirmSearchEscudo() {
        var league = activeLeague.value;
        if (!league) return;
        escudoSearchStep.value = "results";
        escudoSearchResults.value = [];
        escudoSearchError.value = false;
        escudoSearchLoading.value = true;
        searchClubs(league.favTeam, temporadas.value.length ? temporadas.value[0].value : "")
          .then(function (results) { escudoSearchResults.value = results; })
          .catch(function () { escudoSearchError.value = true; })
          .then(function () { escudoSearchLoading.value = false; });
      }
      /** "Ara no": no se vuelve a ofrecer para este equipo hasta que pasen
       *  ESCUDO_REPROMPT_VISITS visitas más (ver checkFavoriteEscudoMissing). */
      function dismissEscudoSearch() {
        var league = activeLeague.value;
        var key = league && normalizeTeamName(league.favTeam);
        if (key) {
          var dismissed = readEscudoDismissals();
          dismissed[key] = visitCount.value;
          try { localStorage.setItem(ESCUDO_DISMISS_KEY, JSON.stringify(dismissed)); } catch (e) {}
        }
        escudoSearchModalOpen.value = false;
      }
      /** El usuario confirma el escudo correcto de entre los resultados: se
       *  aplica al instante al favorito de la liga activa y se guarda en
       *  config/escudoOverrides para que ningún otro usuario de ese equipo
       *  vuelva a ver este mismo problema. */
      function selectEscudoCandidate(candidate) {
        var league = activeLeague.value;
        if (!league || !candidate || !candidate.escudoUrl) return;
        league.favTeamEscudo = candidate.escudoUrl;
        saveUser();
        var key = normalizeTeamName(league.favTeam);
        whenSyncReady(function (sync) {
          if (!sync || !sync.ENABLED || typeof sync.saveEscudoOverride !== "function") return;
          sync.saveEscudoOverride(key, candidate.escudoUrl).catch(function (e) {
            console.warn("No se ha podido guardar el escudo confirmado (se sigue usando local):", e);
          });
        });
        escudoSearchModalOpen.value = false;
      }

      var teamDirectoryLeagues = {}; // caché interna: leagueKey -> [{name, escudo}], solo se rellena si la petición tuvo éxito
      var teamDirectoryPending = {}; // leagueKey -> true mientras su petición está en curso (evita pedirla dos veces a la vez)
      /** Reconstruye la lista plana y sin duplicados de equipos para el
       *  autocompletado, a partir de la caché de ligas ya indexadas. */
      /** Un mismo equipo puede aparecer en varias ligas seguidas; si la
       *  primera que se indexa no trae escudo pero otra sí, nos quedábamos
       *  con la copia sin escudo solo por haber llegado primero. Ahora, si
       *  ya había una entrada sin escudo y aparece otra con escudo, se
       *  sustituye — conservando el orden original (importa para las
       *  sugerencias del buscador de equipo favorito). */
      function rebuildTeamDirectory() {
        var byName = {};
        var order = [];
        Object.keys(teamDirectoryLeagues).forEach(function (key) {
          (teamDirectoryLeagues[key] || []).forEach(function (tm) {
            var norm = normalizeTeamName(tm.name);
            if (!norm) return;
            if (!byName[norm]) { byName[norm] = tm; order.push(norm); }
            else if (!byName[norm].escudo && tm.escudo) { byName[norm] = tm; }
          });
        });
        teamDirectory.value = order.map(function (norm) { return byName[norm]; });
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
          // La clasificación ya trae nombre+escudo de TODOS los equipos
          // inscritos en el grup (incluso los que aún no tienen ningún
          // partido jugado), a diferencia de computeStandings(/partidos)
          // que solo veía los que ya habían aparecido en algún partido.
          fcfFetch("/classificacio?grupId=" + league.grupId)
            .then(function (data) {
              teamDirectoryLeagues[league.key] = mapClassificacio(data).map(function (r) { return { name: r.name, escudo: r.escudo }; });
              rebuildTeamDirectory();
            })
            .catch(function () { /* no se cachea: se reintentará en la próxima llamada */ })
            .then(function () { teamDirectoryPending[league.key] = false; });
        });
      }
      /** Sugerencias del buscador de equipo favorito: se buscan solo dentro
       *  del directorio de la liga que se está editando (favTeamEditIdx),
       *  no en todas las ligas seguidas — un equipo favorito de una liga
       *  concreta solo puede ser uno de los equipos de esa misma liga. */
      var favTeamSuggestions = computed(function () {
        var idx = favTeamEditIdx.value;
        if (idx == null) return [];
        var q = normalizeTeamName(favTeamDraft.value || "");
        if (q.length < 1) return [];
        var league = favoritas.value[idx];
        var list = (league && teamDirectoryLeagues[league.key]) || [];
        var starts = [], contains = [];
        for (var i = 0; i < list.length; i++) {
          var tm = list[i];
          var ni = normalizeTeamName(tm.name).indexOf(q);
          if (ni === 0) starts.push(tm);
          else if (ni > 0) contains.push(tm);
        }
        return starts.concat(contains).slice(0, 6);
      });
      /** El "equipo favorito" resaltado en clasificación/resultados/calendari/
       *  golejadors es siempre el de la liga que se está viendo (activeLeague),
       *  ya que esas vistas están scoped a esa liga. */
      function isFavoriteTeam(name) {
        var league = activeLeague.value;
        return !!(league && league.favTeam) && teamNameMatches(name, league.favTeam);
      }
      /** Abre el editor de equipo favorito de una liga concreta de la lista
       *  (mismo patrón que startEditAlias/aliasDraft). */
      function startFavTeamEdit(idx) {
        favTeamEditIdx.value = idx;
        favTeamDraft.value = (favoritas.value[idx] && favoritas.value[idx].favTeam) || "";
        favTeamSuggestOpen.value = false;
        loadTeamDirectory(); // asegura que el directorio de esa liga esté indexado para el autocompletado
      }
      function cancelFavTeamEdit() {
        favTeamEditIdx.value = null;
        favTeamDraft.value = "";
        favTeamSuggestOpen.value = false;
      }
      function saveFavTeamEdit() {
        var idx = favTeamEditIdx.value;
        if (idx == null) return;
        var league = favoritas.value[idx];
        if (league) {
          league.favTeam = (favTeamDraft.value || "").trim();
          if (!league.favTeam) league.favTeamEscudo = "";
          saveUser();
          refreshLeagueFavoriteEscudos();
        }
        favTeamEditIdx.value = null;
        favTeamDraft.value = "";
        favTeamSuggestOpen.value = false;
      }
      /** Elegir directamente una sugerencia ya trae el escudo (viene del
       *  directorio de esa liga), así que se guarda al instante sin esperar
       *  a refreshLeagueFavoriteEscudos. Si la FCF no tiene escudo para ese
       *  equipo (tm.escudo vacío) — precisamente el motivo por el que el
       *  admin puede haber añadido una corrección a mano — se cae a
       *  overrideEscudoFor, igual que findEscudoForTeamInLeague: si no, un
       *  equipo recién arreglado por el admin se seguiría guardando sin
       *  escudo al elegirlo aquí. */
      function selectFavTeamSuggestion(tm) {
        var idx = favTeamEditIdx.value;
        if (idx == null || !favoritas.value[idx]) return;
        favoritas.value[idx].favTeam = tm.name;
        favoritas.value[idx].favTeamEscudo = tm.escudo || overrideEscudoFor(tm.name) || "";
        saveUser();
        // Reevalúa la lista de "en observación" (ver refreshLeagueFavoriteEscudos):
        // sin esto, una liga que estuvo marcada como "sin escudo" antes de
        // elegir este favorito se quedaba en esa lista para siempre, y el
        // primer resultado normal (standings/teamDirectory) la sacaba de
        // ahí más tarde encendiendo el aviso de Ajustes sin ningún motivo
        // real — el "badge fantasma" reportado.
        refreshLeagueFavoriteEscudos();
        // Elegir una sugerencia ya es la acción completa (nombre + escudo
        // vienen juntos): cierra el editor igual que "Guardar", sin obligar
        // a un segundo toque.
        favTeamEditIdx.value = null;
        favTeamDraft.value = "";
        favTeamSuggestOpen.value = false;
      }
      /** Botón "×" del editor: limpia el favorito de esa liga y cierra. */
      function clearFavTeamEdit() {
        var idx = favTeamEditIdx.value;
        if (idx == null || !favoritas.value[idx]) return;
        favoritas.value[idx].favTeam = "";
        favoritas.value[idx].favTeamEscudo = "";
        favTeamDraft.value = "";
        saveUser();
        refreshLeagueFavoriteEscudos(); // ver comentario en selectFavTeamSuggestion: saca esta liga de "en observación"
      }

      // La FCF ha cambiado el formato de /partidos: antes era directamente el
      // mapa { "1": [...], "2": [...] }, ahora a veces llega envuelto como
      // { partidos: { "1": [...], ... }, jornada: { codjornada, fecha, total } }.
      // Esta función desenvuelve esa forma nueva si aparece, y si no, deja
      // pasar la antigua tal cual (por si la FCF vuelve a cambiarlo o alterna).
      function unwrapPartidos(data) {
        if (data && typeof data === "object" && !Array.isArray(data) && data.partidos && typeof data.partidos === "object") {
          return data.partidos;
        }
        return data;
      }

      function loadLeagueData() {
        var league = activeLeague.value;
        if (!league) return;
        // Además de registrarla al añadirla (addFavorite), la volvemos a
        // registrar aquí: así las ligas que un usuario ya seguía ANTES de
        // que existiera este registro (leagues/) se van rellenando solas en
        // cuanto ese usuario vuelve a abrir la app, sin que el admin tenga
        // que hacer nada ni el usuario tenga que volver a añadirlas.
        registerFollowedLeague(league);
        loading.value = true; error.value = null; partidos.value = {}; standings.value = [];
        Promise.all([
          fcfFetch("/partidos?grupId=" + league.grupId),
          // Si la clasificación oficial falla, no debe tirar abajo toda la
          // pantalla (partidos/calendario siguen siendo útiles): se captura
          // aparte y se cae a computeStandings() como reserva, más abajo.
          fcfFetch("/classificacio?grupId=" + league.grupId).catch(function () { return null; })
        ])
          .then(function (results) {
            var data = unwrapPartidos(results[0]);
            var classificacio = results[1];
            partidos.value = data || {};
            standings.value = classificacio ? mapClassificacio(classificacio) : computeStandings(partidos.value);
            // Resultats por defecto: la jornada "actual" según fecha
            // programada (ver latestJornadaByDate) — no la 1a jornada de la
            // temporada ni la última con datos, sino la que corresponde a
            // hoy. Calendari por defecto: siempre la SIGUIENTE a la que se
            // está jugando de verdad hoy (dayShift 0, sin el adelanto de un
            // día que sí lleva Resultats), o la última si ya no queda
            // ninguna jornada por delante.
            var jks = jornadas.value;
            var playingKey = latestJornadaByDate(partidos.value, jks, 0);
            var playingIdx = jks.indexOf(playingKey);
            selectedJornada.value = latestJornadaByDate(partidos.value, jks, -1) || jks[0] || "1";
            selectedCalJornada.value = (playingIdx === -1 ? jks[0] : jks[Math.min(playingIdx + 1, jks.length - 1)]) || "1";
            refreshLeagueFavoriteEscudos();
            loadTeamDirectory();
            backfillMissingEscudos(); // por si scorers/teamDirectory ya tenían datos de antes (cambio rápido de liga)
          })
          .catch(function (e) { showAlert("error", String((e && e.message) || e)); })
          .then(function () { loading.value = false; });
        // Desfasado a propósito (no a la vez que partidos/classificacio de
        // arriba): disparar las 3 peticiones en el mismo instante es
        // precisamente lo que más fácil hace toparse con el "Queue limit"
        // propio de la FCF cuando está saturada (ver FCF_FETCH_RETRIES).
        setTimeout(loadScorers, 450);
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
        scorerTeamFilter.value = ""; // l'equip filtrat pertany a la lliga anterior — no té sentit mantenir-lo
        scorerFilterOpen.value = false;
        if (!league) { scorers.value = []; return; }
        scorersLoading.value = true;
        fcfFetch("/goleadores?grupId=" + league.grupId + "&temporada=" + league.temporadaId)
          .then(function (data) { scorers.value = Array.isArray(data) ? data : []; })
          .catch(function () { scorers.value = []; })
          .then(function () { scorersLoading.value = false; });
      }
      /** La FCF a veces deja el escudo vacío en /partidos para algún equipo
       *  (en todos sus partidos), pero ese mismo equipo puede traer escudo en
       *  /goleadores (formato de nombre distinto: por eso se compara con
       *  teamNameMatches — flexible, ignora orden/puntuación — y NO con una
       *  igualdad exacta, que fue el bug real por el que este relleno no
       *  estaba funcionando aunque el dato sí existía) o en la clasificación
       *  de OTRA liga que el usuario también sigue (teamDirectory, ya
       *  indexado para el buscador de equipo favorito). Ninguna de las dos
       *  fuentes pide nada extra a la FCF: ya se cargan en paralelo. */
      function findEscudoElsewhere(teamName) {
        for (var i = 0; i < scorers.value.length; i++) {
          var p = scorers.value[i];
          if (p && p.escudo && p.nombre_equipo && teamNameMatches(p.nombre_equipo, teamName)) return p.escudo;
        }
        for (var j = 0; j < teamDirectory.value.length; j++) {
          var tm = teamDirectory.value[j];
          if (tm && tm.escudo && tm.name && teamNameMatches(tm.name, teamName)) return tm.escudo;
        }
        return null;
      }
      function backfillMissingEscudos() {
        if (!standings.value.length) return;
        standings.value.forEach(function (row) {
          // El override manda siempre que exista, aunque row.escudo ya
          // tenga algo — ver el comentario de findEscudoForTeamInLeague:
          // la FCF puede traer un campo NO vacío que apunta a una imagen
          // rota (Cambrils/Prat), así que "ya tiene algo" no basta para
          // saltárselo.
          var override = overrideEscudoFor(row.name);
          if (override) { row.escudo = override; return; }
          if (row.escudo) return;
          var found = findEscudoElsewhere(row.name);
          if (found) row.escudo = found;
        });
      }
      watch(scorers, function () { backfillMissingEscudos(); });
      watch(teamDirectory, function () { backfillMissingEscudos(); });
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
      /** Posición en texto ordinal ("4t"/"4º") para la card del favorito —
       *  ver ORDINAL_CAT arriba. */
      function ordinalPos(n) {
        if (lang.value === "cat") return ORDINAL_CAT[n - 1] || (n + "è");
        return n + "º";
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
      /** Como formatDate(), pero sin hora/minuto — para sitios donde la hora
       *  ya se muestra aparte (p. ej. dentro del círculo del medallón de la
       *  cadena "Els meus partits") y repetirla sería ruido. */
      function formatDateOnly(str) {
        if (!str) return "—";
        var d = new Date(String(str).replace(" ", "T"));
        if (isNaN(d.getTime())) return str;
        try {
          return d.toLocaleDateString(lang.value === "cat" ? "ca-ES" : "es-ES", { day: "2-digit", month: "short" });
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
      /** OJO: antes también consideraba "jugado" cualquier partido con algún
       *  gol marcado (suma de goles > 0), sin mirar CERRADA/ESTADO en
       *  absoluto. Confirmado como un bug real: un partido EN DIRECTO con
       *  marcador parcial (p. ej. 3-0 a falta de acabar) se marcaba como
       *  "FINAL" en el acta, cuando en realidad seguía jugándose — solo por
       *  tener ya algún gol metido. Y CERRADA/ESTADO solos tampoco bastan:
       *  otro caso real confirmado (jornada 1, partido del sábado que viene,
       *  acta oficial de la FCF sin resultado ni alineaciones) los tenía
       *  marcando "final" un partido que ni siquiera se había jugado
       *  todavía. matchIsPlayed() (definida al principio del archivo) exige
       *  además que ya haya pasado la hora de inicio real del partido. */
      function isPlayed(m) {
        return matchIsPlayed(m);
      }
      /** Passarel·la cap a isSuspended() (mòdul) per poder-la fer servir des
       *  de la plantilla, mateix patró que isPlayed()/matchIsPlayed(). */
      function matchSuspended(m) {
        return isSuspended(m);
      }
      /** Passarel·la cap a isAjornat() (mòdul), mateix patró que
       *  isSuspended()/matchSuspended(). */
      function matchAjornat(m) {
        return isAjornat(m);
      }
      /** isPlayed() decide si el partido ha TERMINADO de verdad (para poner
       *  "Final"). Pero un marcador real y visible es una cosa distinta de
       *  "ha terminado": un partido EN DIRECTO con algún gol ya no está
       *  "programado" (mostrar "vs" sería mentira) aunque tampoco haya
       *  acabado — así que el marcador se enseña en cuanto hay algún gol de
       *  verdad, y por separado isPlayed() decide si el texto de debajo dice
       *  "Final" o no. */
      function hasScore(m) {
        return isPlayed(m) || (parseInt(m.GOLES_CASA, 10) || 0) + (parseInt(m.GOLES_FUERA, 10) || 0) > 0;
      }
      /** Clau d'estat d'un partit per a la franja/icona de Resultats,
       *  Calendari i la targeta del favorit — un sol lloc que decideix
       *  "scheduled"/"live"/"final"/"suspended"/"postponed" perquè la
       *  plantilla només l'hagi de consultar, no recalcular-ho cada vegada
       *  amb els mateixos isPlayed()/hasScore()/isSuspended()/isAjornat()
       *  de sempre. Codis ESTADO confirmats amb dades reals: "0" pendent,
       *  "1" finalitzat, "2" ajornat, "3" suspès, "6" en directe — encara no
       *  hi ha codi confirmat per a 1a part/descans/2a part per separat. */
      function matchStateKey(m) {
        if (isSuspended(m)) return "suspended";
        if (isAjornat(m)) return "postponed";
        if (isPlayed(m)) return "final";
        if (isLive(m) || hasScore(m)) return "live";
        return "scheduled";
      }
      /** Text que acompanya la icona d'estat — reutilitza les mateixes
       *  traduccions que ja feia servir el text pla d'abans, així que cap
       *  clau nova d'i18n. */
      function statusLabel(m) {
        var k = matchStateKey(m);
        if (k === "suspended") return t.value.suspended;
        if (k === "postponed") return t.value.postponed;
        if (k === "final") return t.value.final;
        if (k === "live") return t.value.live;
        return formatTime(m.COMIENZO1);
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
      /** A qué zona de standingsTexture pertenece la fila idx de una tabla
       *  de "total" equipos — mismo criterio que ya usa la plantilla para
       *  decidir rank-N/zone-mid/zone-danger (ver index.html), repetido aquí
       *  porque esa decisión vive en el template como expresión inline, no
       *  como función reutilizable. */
      function zoneKeyForIdx(idx, total) {
        if (idx < 3) return "podium";
        if (idx >= total - 3) return "danger";
        return "mid";
      }
      /** Si el admin ha configurado una textura distinta de "por defecto"
       *  para la zona de esta fila, devuelve {texture, style} listo para
       *  :data-tex/:style en la plantilla — style ya trae --tex-opacity y,
       *  si la textura no es "none", también --tex-size (o --tex-angle/
       *  --tex-gap para "floodlight", ver estilos.css). Si la zona sigue en
       *  "default", devuelve null y la fila se queda con el patrón de
       *  fábrica de siempre, sin tocar nada. */
      function rowTexOverride(idx) {
        var zoneKey = zoneKeyForIdx(idx, standings.value.length);
        var cfg = standingsTexture[zoneKey];
        if (!cfg || cfg.texture === "default") return null;
        var style = { "--tex-opacity": cfg.opacity };
        if (cfg.texture !== "none") {
          var size = cfg.size || TEXTURE_DEFAULT_SIZE[cfg.texture];
          if (cfg.texture === "floodlight") {
            style["--tex-angle"] = size + "deg";
            style["--tex-gap"] = (size * 5) + "deg";
          } else {
            style["--tex-size"] = size + "px";
          }
        }
        return { texture: cfg.texture, style: style };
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
      /** El color de cada liga se asigna por su POSICIÓN en favoritas (igual
       *  que leagueTagLabel), no por un hash de su "key": un hash de solo 8
       *  colores posibles podía hacer coincidir el mismo color en dos ligas
       *  distintas por pura casualidad. Por posición, con el máximo de 5
       *  ligas permitidas, siempre salen 5 colores distintos de la paleta. */
      function leagueColor(f) {
        if (!f) return LEAGUE_COLORS[0];
        var idx = favoritas.value.indexOf(f);
        if (idx < 0) idx = 0;
        return LEAGUE_COLORS[idx % LEAGUE_COLORS.length];
      }
      /** Identificador de liga: en vez de un acrónimo (poco intuitivo), el
       *  usuario elige entre letras (A, B, C…), números (1, 2, 3…) o símbolos
       *  al estilo mando de PlayStation — según el orden en que sigue cada liga. */
      function leagueTagLabel(i) {
        if (tagStyle.value === "numbers") return String(i + 1);
        return String.fromCharCode(65 + (i % 26));
      }
      function closeModal() { modalType.value = null; modalData.value = null; modalLoading.value = false; }
      /** El JSON de /api/acta no trae el nombre del jugador dentro de cada
       *  tarjeta (solo id_jugador) — hay que buscarlo en la lista de
       *  jugadores_equipo_local/visitante de esa misma acta, por id. */
      function cardPlayerName(list, idJugador) {
        var arr = list || [];
        for (var i = 0; i < arr.length; i++) {
          if (String(arr[i].id) === String(idJugador)) return arr[i].nombre;
        }
        return null;
      }
      /** Alineación titular/suplente de un equipo (jugadores_equipo_local o
       *  _visitante del acta): la propia FCF marca quién jugó de inicio con
       *  "titular":"1"/"0" en cada jugador, en vez de separarlos ya en dos
       *  listas distintas. */
      function startersOf(list) { return (list || []).filter(function (p) { return p.titular === "1"; }); }
      function substitutesOf(list) { return (list || []).filter(function (p) { return p.titular !== "1"; }); }
      function toggleActaLineup(side) { actaLineupOpen[side] = !actaLineupOpen[side]; }
      /** Goles y tarjetas del acta mezclados en una sola línea de tiempo,
       *  ordenada por minuto (la FCF los manda en dos listas por equipo y
       *  sin orden temporal entre sí). */
      function actaTimeline(acta) {
        if (!acta) return [];
        var out = [];
        function minuteOf(ev) { return parseInt(ev.minuto || ev.MINUTO, 10) || 0; }
        (acta.goles_equipo_local || []).forEach(function (g) {
          out.push({ type: "goal", team: "home", minuto: minuteOf(g), player: g.nombre_jugador || g.NOMBRE || g.nombre || g.JUGADOR || "—" });
        });
        (acta.goles_equipo_visitante || []).forEach(function (g) {
          out.push({ type: "goal", team: "away", minuto: minuteOf(g), player: g.nombre_jugador || g.NOMBRE || g.nombre || g.JUGADOR || "—" });
        });
        /** No tenemos confirmado (por evidencia real) qué valor de
         *  tipo_tarjeta/segunda_amarilla identifica una tarjeta roja directa
         *  en el JSON de la FCF, así que no lo adivinamos. Lo único que SÍ
         *  podemos inferir con seguridad, por pura lógica futbolística y sin
         *  depender de ningún código propio de la FCF, es la segunda
         *  amarilla del mismo jugador en el mismo partido → roja. */
        function pushCards(list, team, roster) {
          var seenCount = {};
          (list || []).forEach(function (c) {
            var id = c.id_jugador;
            seenCount[id] = (seenCount[id] || 0) + 1;
            out.push({
              type: "card", team: team, minuto: minuteOf(c),
              player: cardPlayerName(roster, id) || c.NOMBRE || c.JUGADOR || "—",
              isRed: seenCount[id] > 1
            });
          });
        }
        pushCards(acta.tarjetas_equipo_local, "home", acta.jugadores_equipo_local);
        pushCards(acta.tarjetas_equipo_visitante, "away", acta.jugadores_equipo_visitante);
        out.sort(function (a, b) { return a.minuto - b.minuto; });
        return out;
      }
      function eventIcon(ev) {
        if (ev.type === "goal") return "⚽";
        return ev.isRed ? "🟥" : "🟨";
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
        actaLineupOpen.home = false;
        actaLineupOpen.away = false;
        fcfFetch(FCF_ACTA + m.CODACTA)
          .then(function (acta) { modalData.value = { match: m, acta: acta }; })
          .catch(function () { modalData.value = { match: m, acta: null, error: true }; })
          .then(function () { modalLoading.value = false; });
      }
      /** Botón "Actualitzar dades" DENTRO del acta ya abierta — pensado para
       *  seguir un partido en directo sin cerrar y reabrir el modal cada
       *  vez. A diferencia de openActa(), no vacía modalData ni activa
       *  modalLoading (que sustituiría todo el contenido por el spinner de
       *  pantalla completa): usa su propio estado (actaRefreshing) para que
       *  el acta actual se quede visible mientras llega la respuesta, y solo
       *  se sustituye por la nueva de golpe cuando ya está lista.
       *
       *  IMPORTANTE: el marcador y GOLES_CASA/GOLES_FUERA que se ven en la
       *  cabecera del modal NO vienen del acta (/api/acta/{id}) — vienen del
       *  resumen de /partidos que ya se cargó al abrir la liga. Así que para
       *  que el marcador se ponga al día de verdad (no solo la cronología/
       *  alineaciones del acta) hay que volver a pedir también /partidos y
       *  coger de ahí el partido actualizado por su CODACTA — refrescar solo
       *  el acta nunca iba a cambiar lo que se ve arriba. */
      var actaRefreshing = ref(false);
      function refreshActa() {
        if (!modalData.value || !modalData.value.match || actaRefreshing.value) return;
        var m = modalData.value.match;
        actaRefreshing.value = true;
        var league = activeLeague.value;
        var partidosPromise = league ? fcfFetch("/partidos?grupId=" + league.grupId) : Promise.resolve(null);
        var classificacioPromise = league ? fcfFetch("/classificacio?grupId=" + league.grupId).catch(function () { return null; }) : Promise.resolve(null);
        Promise.all([fcfFetch(FCF_ACTA + m.CODACTA), partidosPromise, classificacioPromise])
          .then(function (results) {
            var acta = results[0];
            var freshPartidos = unwrapPartidos(results[1]);
            var classificacio = results[2];
            var freshMatch = m;
            if (freshPartidos) {
              partidos.value = freshPartidos;
              standings.value = classificacio ? mapClassificacio(classificacio) : computeStandings(freshPartidos);
              Object.keys(freshPartidos).forEach(function (jk) {
                (freshPartidos[jk] || []).forEach(function (fm) {
                  if (String(fm.CODACTA) === String(m.CODACTA)) freshMatch = fm;
                });
              });
            }
            modalData.value = { match: freshMatch, acta: acta };
          })
          .catch(function (e) { console.warn("[refreshActa] No se ha podido actualizar el acta:", e); })
          .then(function () { actaRefreshing.value = false; });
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
            var played = isPlayed(m);
            // "Últims partits" es la trayectoria reciente de resultados YA
            // jugados: partidos.value trae también las jornadas futuras
            // (con marcador 0-0 todavía), y al ordenar por jornada
            // descendente esas salían primero, tapando los resultados
            // reales — se saltan aquí para que la lista empiece de verdad en
            // la última jornada JUGADA (p.ej. en la jornada 4, empieza en la 3).
            if (!played) continue;
            var r = gc === gf ? "D" : (isH ? (gc > gf ? "W" : "L") : (gf > gc ? "W" : "L"));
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
        applyRemoteDefaultsIfNew();
        loadMilestonesEnabledConfig();
        loadThemeOverrides();
        loadStandingsLayoutConfig();
        loadStandingsTextureConfig();
        loadFavCardStyleConfig();
        loadEscudoOverrides();
        setTimeout(function () { splash.value = false; }, 2000);
        // loadUser() (rellena email/favoritas desde local) tiene que ir
        // ANTES de trackVisit()/pullLatestFromCloudOnLoad(): la primera
        // necesita saber si ya hay un email guardado, y la segunda depende
        // de ese email para saber si merece la pena comprobar la nube. El
        // push a Firestore (antes al final de trackVisit()) se dispara
        // aquí, DESPUÉS de que pullLatestFromCloudOnLoad() haya terminado
        // — así nunca sube el estado local (potencialmente desactualizado)
        // por delante de la lectura, pisando cambios más recientes hechos
        // desde otro dispositivo.
        loadUser();
        trackVisit();
        trackTabView(activeTab.value);
        var cloudPullPromise = pullLatestFromCloudOnLoad().then(function () { syncToFirestore(); });
        // "?club=" (enlace de admin con la ficha de un club): independiente
        // del flujo de "?j="/bienvenida de abajo, así que no se encadena con
        // él — solo abre su propio modal si el parámetro está presente.
        handleClubLinkFromUrl();
        // antes de tocar ONBOARDED_KEY: necesita saber si ya era un usuario
        // conocido. Ahora resolver el "?j=código" pasa por Firestore, así
        // que es async — el resto de la secuencia de arranque espera a que
        // termine (se resuelve al instante si no hay "?j=" en la URL, que
        // es el caso normal para la inmensa mayoría de visitas).
        var joinPromise = handleJoinFromLink().then(function () {
          if (!localStorage.getItem(ONBOARDED_KEY)) {
            localStorage.setItem(ONBOARDED_KEY, "1");
            welcomeModalOpen.value = true;
          }
          return Promise.all([loadTemporadas(), loadDisciplinas()])
            .catch(function (e) { console.warn(e); })
            .then(function () {
              if (favoritas.value.length) loadLeagueData();
              else activeTab.value = "settings";
            });
        });
        // El aviso de "rellena tu perfil" espera a las dos cadenas de arriba:
        // a cloudPullPromise porque email/userName pueden venir de la nube
        // (otro dispositivo) y todavía no haberse aplicado en local cuando
        // arranca esta función; a joinPromise porque decide si toca abrir el
        // modal de bienvenida, y los dos modales no deben pisarse.
        Promise.all([cloudPullPromise, joinPromise]).then(function () {
          if (!welcomeModalOpen.value) checkAdminInviteThenMaybePrompt();
        });
      });

      return {
        t: t, lang: lang, setLang: setLang, splash: splash, loading: loading, error: error, alertKind: alertKind,
        isByeMatch: isByeMatch, byeTeam: byeTeam,
        successRevealed: successRevealed, confettiStyle: confettiStyle,
        email: email, userName: userName, userInitials: userInitials, favoritas: favoritas, activeLeagueIdx: activeLeagueIdx, activeLeague: activeLeague,
        syncStatus: syncStatus,
        avatarUrl: avatarUrl, triggerAvatarPicker: triggerAvatarPicker, onAvatarFileChange: onAvatarFileChange,
        leagueMenuOpen: leagueMenuOpen, toggleLeagueMenu: toggleLeagueMenu,
        leaguesAccordionOpen: leaguesAccordionOpen, toggleLeaguesAccordion: toggleLeaguesAccordion,
        addLeagueOpen: addLeagueOpen, addLeagueFieldOpen: addLeagueFieldOpen,
        openAddLeagueModal: openAddLeagueModal, closeAddLeagueModal: closeAddLeagueModal, toggleAddLeagueField: toggleAddLeagueField,
        addLeagueTab: addLeagueTab, setAddLeagueTab: setAddLeagueTab,
        clubSearchQuery: clubSearchQuery, clubSearchResults: clubSearchResults, clubSearchLoading: clubSearchLoading,
        clubSearchError: clubSearchError, clubSearchSearched: clubSearchSearched,
        onClubSearchInput: onClubSearchInput, selectClubFromSearch: selectClubFromSearch,
        labelOf: labelOf,
        useFavoriteWallpaper: useFavoriteWallpaper, hasAnyFavoriteTeam: hasAnyFavoriteTeam,
        favTeamEditIdx: favTeamEditIdx, favTeamDraft: favTeamDraft, favTeamSuggestOpen: favTeamSuggestOpen,
        favTeamEditLeague: favTeamEditLeague,
        favTeamSuggestions: favTeamSuggestions, loadTeamDirectory: loadTeamDirectory,
        startFavTeamEdit: startFavTeamEdit, cancelFavTeamEdit: cancelFavTeamEdit, saveFavTeamEdit: saveFavTeamEdit,
        selectFavTeamSuggestion: selectFavTeamSuggestion, clearFavTeamEdit: clearFavTeamEdit,
        escudoBadgeUnseen: escudoBadgeUnseen,
        escudoSearchModalOpen: escudoSearchModalOpen, escudoSearchStep: escudoSearchStep,
        escudoSearchResults: escudoSearchResults, escudoSearchLoading: escudoSearchLoading, escudoSearchError: escudoSearchError,
        confirmSearchEscudo: confirmSearchEscudo, dismissEscudoSearch: dismissEscudoSearch, selectEscudoCandidate: selectEscudoCandidate,
        favoriteWallpaperUrl: favoriteWallpaperUrl, wallpaperBlurPx: wallpaperBlurPx,
        wallpaperOpacity: wallpaperOpacity, setWallpaperOpacity: setWallpaperOpacity, commitWallpaperOpacity: commitWallpaperOpacity,
        toggleFavoriteWallpaper: toggleFavoriteWallpaper, isFavoriteTeam: isFavoriteTeam,
        temporadas: temporadas, disciplinas: disciplinas, competicions: competicions,
        grupos: grupos, selTemporada: selTemporada, selDisciplina: selDisciplina, selCompeticio: selCompeticio,
        selGrupo: selGrupo, addFavorite: addFavorite,
        competicionsLoading: competicionsLoading, gruposLoading: gruposLoading,
        competicionsLoadError: competicionsLoadError, gruposLoadError: gruposLoadError,
        loadCompeticions: loadCompeticions, loadGrupos: loadGrupos,
        shareLeague: shareLeague,
        requestRemove: requestRemove, cancelRemove: cancelRemove, confirmRemove: confirmRemove,
        confirmDeleteIdx: confirmDeleteIdx,
        startEditAlias: startEditAlias, saveAlias: saveAlias, cancelAlias: cancelAlias,
        aliasEditIdx: aliasEditIdx, aliasDraft: aliasDraft, leagueLabel: leagueLabel, zoneClass: zoneClass,
        leagueColor: leagueColor,
        nameModalOpen: nameModalOpen, nameDraft: nameDraft, emailDraft: emailDraft, openNameModal: openNameModal, closeNameModal: closeNameModal, saveName: saveName,
        profilePromptActive: profilePromptActive,
        contactModalOpen: contactModalOpen, contactDraft: contactDraft, contactSending: contactSending,
        openContactModal: openContactModal, closeContactModal: closeContactModal, sendContactMessage: sendContactMessage,
        leagueLimitRequestSending: leagueLimitRequestSending, leagueLimitRequestSent: leagueLimitRequestSent,
        requestMoreLeagues: requestMoreLeagues,
        aliasModalOpen: aliasModalOpen, aliasModalDraft: aliasModalDraft, closeAliasModal: closeAliasModal,
        clubTeamsModalOpen: clubTeamsModalOpen, clubTeamsLoading: clubTeamsLoading, clubTeamsLoadFailed: clubTeamsLoadFailed,
        clubInfo: clubInfo, clubTeamsResolving: clubTeamsResolving, clubTeamsResolveProgress: clubTeamsResolveProgress, clubTeamsAddedIds: clubTeamsAddedIds,
        clubVisibleTeams: clubVisibleTeams, clubInactiveCount: clubInactiveCount, clubTeamsResolution: clubTeamsResolution,
        closeClubTeamsModal: closeClubTeamsModal, addTeamFromClub: addTeamFromClub,
        welcomeModalOpen: welcomeModalOpen, closeWelcomeModal: closeWelcomeModal,
        mode: mode, setMode: setMode, toggleDayNight: toggleDayNight, themeId: themeId, setTheme: setTheme,
        navStyle: navStyle,
        standingsStyle: standingsStyle, standingsGap: standingsGap,
        rowTexOverride: rowTexOverride,
        favCardStyle: favCardStyle, favCardCrestScale: favCardCrestScale, ordinalPos: ordinalPos,
        favCardFloatLift: favCardFloatLift, favCardFloatLeft: favCardFloatLeft,
        favCrestDominantColor: favCrestDominantColor,
        fabStyle: fabStyle, setFabStyle: setFabStyle,
        tagStyle: tagStyle, setTagStyle: setTagStyle,
        leagueTagLabel: leagueTagLabel,
        visitCount: visitCount, todayVisitCount: todayVisitCount, weekVisitCount: weekVisitCount,
        maxFavoritas: maxFavoritas, nextFavoritasUnlock: nextFavoritasUnlock,
        streakCount: streakCount, unlockedMilestones: unlockedMilestones, milestones: milestones, recentWeeks: recentWeeks,
        loyaltyUnlocked: loyaltyUnlocked, visibleMilestones: visibleMilestones,
        isMilestoneUnlocked: isMilestoneUnlocked, isMilestoneActive: isMilestoneActive, applyMilestoneReward: applyMilestoneReward,
        milestoneRewardLabel: milestoneRewardLabel, milestoneProgressLabel: milestoneProgressLabel,
        milestoneCurrentProgress: milestoneCurrentProgress, milestoneProgressFraction: milestoneProgressFraction,
        rewardModalOpen: rewardModalOpen, rewardModalData: rewardModalData, rewardRevealed: rewardRevealed,
        closeRewardModal: closeRewardModal, applyRewardFromModal: applyRewardFromModal,
        forceReloadLeague: forceReloadLeague,
        isIOS: isIOS, canShowInstallBanner: canShowInstallBanner, showInstallSettingsRow: showInstallSettingsRow,
        iosInstallModalOpen: iosInstallModalOpen, installApp: installApp,
        dismissInstallBanner: dismissInstallBanner, closeIosInstallModal: closeIosInstallModal,
        activeTab: activeTab, standings: standings, hasZoneData: hasZoneData, jornadas: jornadas, selectedJornada: selectedJornada,
        scorers: scorers, scorersLoading: scorersLoading, scorerInitials: scorerInitials,
        scorerTeamFilter: scorerTeamFilter, scorerFilterOpen: scorerFilterOpen, scorerTeams: scorerTeams,
        filteredScorers: filteredScorers, scorerFilterEscudo: scorerFilterEscudo,
        toggleScorerFilter: toggleScorerFilter, selectScorerTeamFilter: selectScorerTeamFilter,
        selectedCalJornada: selectedCalJornada,
        calActiveTab: calActiveTab, favTeamChain: favTeamChain, othersByJornada: othersByJornada,
        currentMatches: currentMatches, resultsGroups: resultsGroups, calendarGroups: calendarGroups, formatDayHeader: formatDayHeader, selectLeague: selectLeague,
        formatDate: formatDate, formatDateOnly: formatDateOnly, formatTime: formatTime, isPlayed: isPlayed, hasScore: hasScore,
        matchStateKey: matchStateKey, statusLabel: statusLabel,
        isSuspended: matchSuspended, isAjornat: matchAjornat,
        escudoUrl: escudoUrl, badgeUrl: badgeUrl, pngBadgeUrl: pngBadgeUrl, initialsDataUri: initialsDataUri, teamBadgeColor: teamBadgeColor, teamFormFull: teamFormFull,
        modalType: modalType, modalLoading: modalLoading, modalData: modalData,
        closeModal: closeModal, openActa: openActa, openTeam: openTeam, openField: openField, fieldMapEmbedUrl: fieldMapEmbedUrl,
        actaRefreshing: actaRefreshing, refreshActa: refreshActa,
        startersOf: startersOf, substitutesOf: substitutesOf, actaTimeline: actaTimeline, eventIcon: eventIcon,
        actaLineupOpen: actaLineupOpen, toggleActaLineup: toggleActaLineup,
        lineupDisplayMode: lineupDisplayMode, setLineupDisplayMode: setLineupDisplayMode,
        wdlLetter: wdlLetter
      };
    }
  }).mount("#app");
})();
