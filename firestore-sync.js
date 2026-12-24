/**
 * nouFutbolCAT — firestore-sync.js
 *
 * Módulo preparado para sincronizar los datos de localStorage con Firestore
 * más adelante. Hoy no hace ninguna llamada de red: FIRESTORE_ENABLED está
 * en false y todo el módulo se queda inerte hasta que se active a propósito.
 *
 * CÓMO ACTIVARLO CUANDO HAYA UN PROYECTO DE FIREBASE:
 *   1. Crea un proyecto en https://console.firebase.google.com, activa
 *      Firestore y (opcional) Authentication → Anónimo.
 *   2. Pega la config del proyecto (Configuración del proyecto → tus apps →
 *      config del SDK) en FIREBASE_CONFIG, más abajo.
 *   3. Cambia FIRESTORE_ENABLED a true.
 *   4. Añade en index.html, justo antes de `<script src="./app.js"></script>`:
 *        <script type="module" src="./firestore-sync.js"></script>
 *      (type="module" es obligatorio: el SDK de Firebase se carga como
 *      módulo ES desde la CDN oficial de Google, sin build step).
 *   5. Reglas de seguridad de Firestore para empezar (solo exige que haya
 *      alguien autenticado, aunque sea de forma anónima — ver más abajo por
 *      qué el id del documento NO es igual al uid de esa sesión anónima):
 *        rules_version = '2';
 *        service cloud.firestore {
 *          match /databases/{database}/documents {
 *            match /users/{userId} {
 *              allow read, write: if request.auth != null;
 *            }
 *            match /config/{doc} {
 *              allow read: if true;
 *              allow write: if request.auth != null;
 *            }
 *            match /leagues/{leagueKey} {
 *              allow read: if true;
 *              allow write: if request.auth != null;
 *              match /followers/{userId} {
 *                allow read: if true;
 *                allow write: if request.auth != null;
 *              }
 *            }
 *            match /messages/{messageId} {
 *              allow create: if request.auth != null;
 *              allow read, update, delete: if request.auth != null
 *                && request.auth.token.firebase.sign_in_provider == 'password';
 *            }
 *            match /shareLinks/{code} {
 *              allow read: if true;
 *              allow create: if request.auth != null;
 *            }
 *            match /clubTeamsCache/{clubId} {
 *              allow read: if true;
 *              allow write: if request.auth != null;
 *            }
 *          }
 *        }
 *      (leagues/{key}/followers/{userId} — un doc por usuario que sigue esa
 *      liga, id = su mismo userId de users/ — es lo que permite saber si
 *      una liga se queda sin nadie siguiéndola al borrarla de favoritas
 *      (unregisterFollowedLeague más abajo): en vez de un contador que se
 *      pueda desincronizar, se borra el doc de este usuario y se cuenta de
 *      verdad cuántos quedan con getCountFromServer(); si son 0, se borra
 *      también leagues/{key}. Escribir aquí es idempotente —da igual
 *      cuántas veces se repita para el mismo usuario/liga, nunca duplica—
 *      así que registerFollowedLeague() puede llamarse tantas veces como
 *      haga falta sin miedo a "contar de más".)
 *      (clubTeamsCache/ es la caché compartida del modal "Equips del club",
 *      ver fetchClubTeamsCache/saveClubTeamsCache más abajo: resolver a qué
 *      liga real pertenece cada equipo de un club es caro — decenas de
 *      peticiones a fcf.cat — así que solo lo hace de verdad quien abre el
 *      enlace de ese club por primera vez (o cuando la caché ya es vieja);
 *      esa persona escribe el resultado aquí y todo el que abra el mismo
 *      enlace después lo recibe al instante con una sola lectura pública.)
 *      (messages/ es la única colección con reglas distintas: cualquier
 *      sesión puede escribir un mensaje —incluida una anónima, la de un
 *      usuario normal de la app—, pero solo puede leerlos quien haya entrado
 *      con Email/contraseña de verdad, es decir, admin-login.html. Así no
 *      hace falta guardar ningún email de admin a fuego en las reglas: como
 *      solo admin.html usa ese proveedor de login, sign_in_provider ya
 *      distingue "es el admin" de "es un usuario cualquiera".)
 *      (Esto significa que cualquier sesión anónima puede leer/escribir
 *      cualquier documento de usuario — suficiente para un proyecto en fase
 *      inicial sin backend propio, pero no aísla los datos de un usuario de
 *      otro. El día que haga falta más seguridad real, hay que sustituir la
 *      identidad anónima por una autenticación real — email/contraseña o
 *      Google, por ejemplo — y volver a la regla estricta
 *      request.auth.uid == userId. El documento config/appDefaults — los
 *      valores por defecto para usuarios nuevos que se editan desde el panel
 *      de admin — es de lectura pública sin sesión, porque un visitante que
 *      abre la app por primera vez todavía no se ha autenticado en nada
 *      cuando hace falta leerlo; solo se puede escribir con sesión.)
 *
 * QUÉ ID DE USUARIO SE USA (ver resolveUserId más abajo):
 *   - Si el usuario ha escrito un email válido en Ajustes, ese email
 *     (normalizado) es el id del documento — legible y útil para atención
 *     al usuario.
 *   - Si no hay email, se usa un id propio guardado en localStorage
 *     (newfutbolcat_device_id) — NO se intenta "sacar un ID" del hardware
 *     del móvil: eso no es fiable ni accesible desde una web (ver la
 *     explicación que te di sobre las técnicas de fingerprinting).
 *   - En los dos casos se inicia sesión anónima con Firebase Authentication
 *     (signInAnonymously) SOLO para que Firestore acepte la escritura según
 *     la regla de seguridad de arriba (request.auth != null) — ese uid de
 *     sesión no se usa como id del documento, es un requisito técnico de
 *     Firestore, nada más.
 */
(function () {
  "use strict";

  var FIRESTORE_ENABLED = true;

  // authDomain apunta al dominio real de Hosting (noufutbolcat.web.app), NO
  // al .firebaseapp.com por defecto: Firebase Auth usa un iframe oculto en
  // ese dominio para varias operaciones internas (incluida signInAnonymously),
  // y si no coincide con el dominio donde vive la app de verdad, el
  // navegador lo trata como almacenamiento de tercero y se lo bloquea
  // (visto de verdad: "Partitioned cookie or storage access..." en consola,
  // seguido de auth/network-request-failed). Firebase Hosting sirve las
  // rutas /__/auth/* automáticamente en cualquier dominio conectado al
  // proyecto, así que apuntar aquí no requiere nada más — solo hay que
  // comprobar que noufutbolcat.web.app aparece en Firebase Console →
  // Authentication → Settings → Authorized domains (normalmente ya está,
  // Firebase lo añade solo al activar Hosting).
  var FIREBASE_CONFIG = {
    apiKey: "AIzaSyAXAYvCQ-XS0x5JmJwzXFcIAV8kKGcCm-Q",
    authDomain: "noufutbolcat.web.app",
    projectId: "noufutbolcat",
    storageBucket: "noufutbolcat.firebasestorage.app",
    messagingSenderId: "1058399120596",
    appId: "1:1058399120596:web:b8edb292f2c7cabc6a9f41"
  };

  var FIREBASE_SDK_VERSION = "10.14.1";
  var DEVICE_ID_KEY = "newfutbolcat_device_id";

  // ---- Claves de localStorage que ya usa la app (ver inventario) ----
  var LS_KEYS = {
    user: "newfutbolcat_user",
    prefs: "newfutbolcat_prefs",
    lang: "newfutbolcat_lang",
    onboarded: "newfutbolcat_onboarded",
    visits: "newfutbolcat_visits",
    activity: "newfutbolcat_activity",
    streak: "newfutbolcat_streak",
    unlocks: "newfutbolcat_unlocks"
  };

  function readJSON(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  /** UUID v4 estable por navegador/dispositivo, generado una sola vez y
   *  reutilizado siempre — no es un ID de hardware, es un ID propio nuestro
   *  guardado en local. crypto.randomUUID() está disponible en todos los
   *  navegadores modernos (2022+); el fallback cubre el resto. */
  function getOrCreateLocalDeviceId() {
    try {
      var existing = localStorage.getItem(DEVICE_ID_KEY);
      if (existing) return existing;
      var id = (window.crypto && window.crypto.randomUUID)
        ? window.crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
            var r = (Math.random() * 16) | 0;
            var v = c === "x" ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          });
      localStorage.setItem(DEVICE_ID_KEY, id);
      return id;
    } catch (e) {
      // localStorage no disponible (modo privado estricto, etc.): id de solo esta sesión
      return "session_" + Date.now();
    }
  }

  function isValidEmail(email) {
    return !!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  /** El email es siempre el identificador preferido si existe (es humano,
   *  legible y sirve para atención al usuario); si no, se resuelve más abajo
   *  contra el UID anónimo de Firebase Auth una vez el módulo esté activo. */
  function resolveUserId() {
    var user = readJSON(LS_KEYS.user);
    var email = user && user.email ? String(user.email).trim().toLowerCase() : "";
    if (isValidEmail(email)) return { id: email, kind: "email" };
    return { id: getOrCreateLocalDeviceId(), kind: "anonymous-local" };
  }

  /** Junta las 6 claves de localStorage en un único documento, con la misma
   *  forma que tendrá users/{userId} en Firestore. */
  function collectLocalData() {
    var user = readJSON(LS_KEYS.user) || {};
    var prefs = readJSON(LS_KEYS.prefs) || {};
    var activity = readJSON(LS_KEYS.activity) || {};
    return {
      profile: {
        email: user.email || "",
        userName: user.userName || "",
        avatarUrl: user.avatarUrl || ""
      },
      // El equipo favorito y su escudo van dentro de cada liga (favTeam/
      // favTeamEscudo en cada objeto de favoritas[]), no como un valor único
      // aparte — así cada liga puede tener el suyo.
      favoritas: user.favoritas || [],
      prefs: prefs,
      lang: localStorage.getItem(LS_KEYS.lang) || "cat",
      onboarded: localStorage.getItem(LS_KEYS.onboarded) === "1",
      visits: parseInt(localStorage.getItem(LS_KEYS.visits), 10) || 0,
      activity: activity,
      streak: parseInt(localStorage.getItem(LS_KEYS.streak), 10) || 0,
      unlocks: (function () {
        try { return JSON.parse(localStorage.getItem(LS_KEYS.unlocks) || "[]"); } catch (e) { return []; }
      })()
    };
  }

  // ---- A partir de aquí, todo requiere FIRESTORE_ENABLED = true ----
  var _firebaseApp = null;
  var _db = null;
  var _auth = null;
  var _uid = null;
  var _firestoreInstance = null;

  function loadFirebaseModules() {
    var base = "https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/";
    return Promise.all([
      import(base + "firebase-app.js"),
      import(base + "firebase-auth.js"),
      import(base + "firebase-firestore.js")
    ]);
  }

  /** El SDK de Firestore para navegador usa por defecto "long polling"
   *  (streaming por HTTP contra firestore.googleapis.com/.../channel) para
   *  imitar una conexión en tiempo real. Muchos bloqueadores de anuncios o
   *  de privacidad (uBlock Origin, protección de seguimiento de Firefox,
   *  Brave Shields...) identifican esa URL como "tracking" y la bloquean
   *  —sin dar ningún error visible al usuario, solo mensajes en la
   *  consola tipo "Backend didn't respond" / "CORS request did not
   *  succeed" / "transport errored"—, dejando el cliente permanentemente
   *  en modo offline: todo lo que se guarda se queda solo en local y nunca
   *  llega a la nube, aunque la app parezca funcionar con normalidad.
   *  initializeFirestore({experimentalAutoDetectLongPolling: true}) hace
   *  que el SDK detecte que el long polling normal no funciona y cambie de
   *  estrategia de transporte automáticamente, sin pedirle nada al
   *  usuario (no hace falta que desactive su bloqueador). Solo se puede
   *  llamar UNA vez por app — de ahí este único punto compartido entre
   *  initFirestoreSync() (con sesión) e initDbOnly() (lectura pública),
   *  para no intentar inicializarlo dos veces. */
  function getOrInitFirestore(dbMod) {
    if (_firestoreInstance) return _firestoreInstance;
    _firestoreInstance = dbMod.initializeFirestore(_firebaseApp, {
      experimentalAutoDetectLongPolling: true,
      useFetchStreams: false
    });
    return _firestoreInstance;
  }

  /** Inicializa Firebase, inicia sesión anónima SIEMPRE (haya email o no) y
   *  deja la conexión lista para pushUserData()/pullUserData(). Se puede
   *  llamar varias veces sin problema.
   *
   *  IMPORTANTE: antes esto solo hacía signInAnonymously() cuando no había
   *  email, y usaba el email tal cual como docId cuando sí lo había. Eso
   *  dejaba a esos usuarios sin sesión (request.auth == null en Firestore),
   *  así que TODAS sus escrituras se rechazaban por permisos y nada se
   *  guardaba en la base de datos — sin ningún error visible para el
   *  usuario, solo un console.warn silencioso. Iniciar sesión anónima
   *  siempre soluciona eso: el documento se sigue guardando con el email
   *  como docId (identificador legible), pero ya hay un usuario autenticado
   *  detrás de la escritura.
   *
   *  IMPORTANTE 2: _uid se re-resuelve en CADA llamada (no solo la primera
   *  vez que se inicializa _db). trackVisit() ya llama a esto al arrancar
   *  la app, antes de que el usuario haya tenido ocasión de escribir su
   *  email (p. ej. en el modal de bienvenida) — si _uid se quedara fijado
   *  para siempre en ese primer valor (el id anónimo del dispositivo), el
   *  email que el usuario escribe justo después nunca se usaría como docId
   *  DENTRO DE LA MISMA SESIÓN, y con él tampoco funcionaría "recuperar mis
   *  datos" con el mismo email en un dispositivo nuevo: el push seguiría
   *  yendo a users/{deviceId} en vez de a users/{email} hasta la siguiente
   *  vez que se recargara la página entera. */
  function initFirestoreSync() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);

    if (_db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return reresolveUidIfChanged(dbMod); });
    }

    return loadFirebaseModules().then(function (mods) {
      var appMod = mods[0], authMod = mods[1], dbMod = mods[2];
      _firebaseApp = appMod.initializeApp(FIREBASE_CONFIG);
      _auth = authMod.getAuth(_firebaseApp);
      _db = getOrInitFirestore(dbMod);

      var resolved = resolveUserId();
      _uid = resolved.id;
      return authMod.signInAnonymously(_auth).then(function () {
        // signInAnonymously() resuelve en cuanto la llamada REST de auth
        // termina, pero eso no garantiza que el SDK de Firestore ya tenga
        // el token nuevo listo para sus propias peticiones — hay una
        // ventana muy corta (típica en un arranque en frío, todo
        // inicializándose a la vez) en la que una escritura inmediata
        // puede salir SIN el token todavía adjunto y Firestore la rechaza
        // con "Missing or insufficient permissions", aunque las reglas
        // sean correctas y el login haya funcionado. Esperar explícitamente
        // a onAuthStateChanged (el patrón recomendado por Firebase para
        // este caso) asegura que el propio SDK ya ha terminado de procesar
        // la sesión antes de que sigamos.
        return waitForAuthReady(authMod);
      }).then(function () {
        // Ver comentario "IMPORTANTE" de arriba: si ya resolvemos por email
        // desde el primer momento, migramos (y borramos) el documento
        // anónimo de este dispositivo, si existe.
        if (resolved.kind === "email") return migrateAnonymousDocIfAny(dbMod);
      }).then(function () {
        return _db;
      });
    });
  }

  function waitForAuthReady(authMod) {
    return new Promise(function (resolve) {
      var unsub = authMod.onAuthStateChanged(_auth, function (user) {
        if (user) { if (unsub) unsub(); resolve(user); }
      });
    });
  }

  /** Comprueba si resolveUserId() daría ahora un id distinto al que
   *  tenemos en _uid (típico: el usuario acaba de escribir su email tras
   *  arrancar como anónimo) y, si es así, migra el documento anónimo al de
   *  email — todo dentro de la misma carga de página, sin esperar a un
   *  recargar. No hace ninguna escritura si el id no ha cambiado. */
  function reresolveUidIfChanged(dbMod) {
    var resolved = resolveUserId();
    if (resolved.id === _uid) return _db;
    var previousWasAnonymous = resolved.kind === "email";
    _uid = resolved.id;
    if (previousWasAnonymous) return migrateAnonymousDocIfAny(dbMod).then(function () { return _db; });
    return _db;
  }

  /** Ver comentario en initFirestoreSync(). Solo hace algo de verdad la
   *  primera vez: en cuanto el documento anónimo se borra, las siguientes
   *  cargas ya no lo encuentran (getDoc devuelve "no existe") y esta función
   *  no hace ninguna escritura de más.
   *
   *  IMPORTANTE 1: si users/{email} YA EXISTE (usuario que vuelve con datos
   *  reales de otro dispositivo/sesión), NO se hace el merge del documento
   *  anónimo sobre él. Antes sí se hacía siempre, y eso era destructivo: el
   *  documento anónimo de ESTE dispositivo casi siempre tiene favoritas
   *  vacío recién creado (justo el primer trackVisit() del arranque, antes
   *  de que el usuario escriba nada), y un merge en Firestore SUSTITUYE el
   *  array entero — así que ese "vacío" borraba las ligas reales que el
   *  usuario ya tenía guardadas bajo su email. Si el doc de email ya
   *  existe, nos limitamos a borrar el anónimo huérfano y dejamos que
   *  pullUserData() (restoreFromEmailIfAny() en app.js) sea quien restaure
   *  esos datos reales, sin arriesgarnos a pisarlos aquí.
   *
   *  IMPORTANTE 2: si el documento anónimo de ESTE dispositivo no tiene
   *  ninguna liga (lo normal: se crea vacío nada más arrancar, antes de que
   *  el usuario haga nada), NO lo migramos al docId del email aunque ese
   *  docId todavía no exista — nos limitamos a borrarlo. Si lo
   *  migráramos igualmente, "ocuparíamos" users/{email} con un documento
   *  vacío; y si ese email SÍ tenía datos reales en OTRO dispositivo que
   *  todavía no se hubiera migrado (p. ej. porque no se ha vuelto a abrir
   *  desde que existe esta lógica), esa migración futura encontraría el
   *  hueco ya "ocupado" por el de arriba (aunque estuviera vacío) y se
   *  cancelaría sola por el check IMPORTANTE 1 — dejando el email
   *  "secuestrado" para siempre con datos vacíos y sin recuperar nunca los
   *  reales. Solo migramos cuando de verdad hay algo que merezca la pena
   *  llevarse. */
  function migrateAnonymousDocIfAny(dbMod) {
    var deviceId = getOrCreateLocalDeviceId();
    if (!deviceId || deviceId === _uid) return Promise.resolve();
    var oldRef = dbMod.doc(_db, "users", deviceId);
    var newRef = dbMod.doc(_db, "users", _uid);
    return dbMod.getDoc(oldRef).then(function (snap) {
      if (!snap || !snap.exists()) return null;
      var oldData = snap.data() || {};
      delete oldData.updatedAt;
      var hasMeaningfulData = !!(oldData.favoritas && oldData.favoritas.length);
      if (!hasMeaningfulData) return dbMod.deleteDoc(oldRef);
      return dbMod.getDoc(newRef).then(function (existingSnap) {
        // No basta con "existe": un dispositivo distinto pudo haber creado
        // ya users/{email} vacío (p. ej. al escribir el email por primera
        // vez sin tener aún ninguna liga) — eso no cuenta como "datos
        // reales que proteger", así que si el documento existente está
        // igual de vacío, sí dejamos migrar encima los datos (reales) de
        // este dispositivo.
        var existingData = existingSnap && existingSnap.exists() ? existingSnap.data() : null;
        var targetHasMeaningfulData = !!(existingData && existingData.favoritas && existingData.favoritas.length);
        var migration = targetHasMeaningfulData ? Promise.resolve() : dbMod.setDoc(newRef, oldData, { merge: true });
        return migration.then(function () { return dbMod.deleteDoc(oldRef); });
      });
    }).catch(function (e) {
      console.warn("No se pudo migrar el documento anónimo previo a email:", e);
    });
  }

  /** Reintenta UNA vez cualquier escritura protegida (auth != null) de
   *  Firestore si el primer intento falla por "permission-denied": puede
   *  pasar en un arranque en frío si, pese a esperar a onAuthStateChanged,
   *  el token todavía no ha terminado de propagarse del todo a las
   *  peticiones SALIENTES del SDK de Firestore (una cosa es que la sesión
   *  ya esté confirmada, otra que el cliente de Firestore ya la esté usando
   *  en sus propias peticiones) — un solo reintento con un respiro corto es
   *  red de seguridad de sobra para ese caso raro, sin reintentar
   *  infinitamente ante un fallo real (reglas de seguridad desactualizadas
   *  en la consola, feature nueva cuya regla aún no se ha pegado, etc. — en
   *  esos casos el reintento fallará igual, y el error sigue subiendo tal
   *  cual para que quien llame lo pueda loguear). Usada por toda escritura
   *  que pase por initFirestoreSync() (pushUserData, registerFollowedLeague,
   *  unregisterFollowedLeague, saveEscudoOverride, saveClubTeamsCache,
   *  createShareLink, sendMessageToAdmin). */
  function withPermissionRetry(attempt) {
    return attempt().catch(function (e) {
      if (e && e.code === "permission-denied") {
        return new Promise(function (resolve) { setTimeout(resolve, 700); }).then(attempt);
      }
      throw e;
    });
  }

  /** Sube (merge, no sobrescribe) los datos actuales de localStorage al
   *  documento users/{uid}. Pensada para llamarse tras cada savePrefs()/
   *  saveUser() reales de app.js el día que se active esto. */
  function pushUserData() {
    if (!FIRESTORE_ENABLED) return Promise.resolve();
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      var ref = dbMod.doc(_db, "users", _uid);
      var data = collectLocalData();
      data.updatedAt = dbMod.serverTimestamp();
      return withPermissionRetry(function () { return dbMod.setDoc(ref, data, { merge: true }); });
    });
  }

  // ---- Valores por defecto para usuarios nuevos, configurados desde el
  // panel de admin (config/appDefaults). Lectura pública sin necesidad de
  // sesión (ver reglas de seguridad) para no obligar a un usuario que
  // acaba de abrir la app por primera vez a esperar un signInAnonymously()
  // solo para leer un documento que no es sensible. ----
  var _dbReadOnly = null;
  function initDbOnly() {
    if (_dbReadOnly) return Promise.resolve(_dbReadOnly);
    var base = "https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/";
    return Promise.all([import(base + "firebase-app.js"), import(base + "firebase-firestore.js")])
      .then(function (mods) {
        var appMod = mods[0], dbMod = mods[1];
        if (!_firebaseApp) _firebaseApp = appMod.initializeApp(FIREBASE_CONFIG);
        _dbReadOnly = getOrInitFirestore(dbMod);
        return _dbReadOnly;
      });
  }
  function fetchAppDefaults() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "config", "appDefaults")); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }
  /** Logros del catálogo desactivados por el admin (config/milestones,
   *  mismo doc que edita admin.html). Igual que fetchAppDefaults, lectura
   *  pública sin sesión. */
  function fetchMilestonesConfig() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "config", "milestones")); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }

  /** Colores de tema retocados desde el editor visual del panel de admin
   *  (config/themeOverrides, un solo doc con una clave "temaId|modo" por
   *  cada combinación editada). Igual que fetchAppDefaults, lectura pública
   *  sin sesión — así se aplican en cuanto carga la app, sin publicar nada. */
  function fetchThemeOverrides() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "config", "themeOverrides")); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }

  /** Estilo de la tabla de Classificació (config/standingsLayout —
   *  {style: "block"|"gapped", gap: number}), editado desde el editor de
   *  temas del panel de admin. Igual que fetchThemeOverrides, lectura
   *  pública sin sesión. */
  function fetchStandingsLayoutConfig() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "config", "standingsLayout")); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }

  /** Texturas por zona de la tabla de Classificació (config/standingsTexture
   *  — {podium: {texture, opacity, size}, mid: {...}, danger: {...}}),
   *  editadas desde el mismo bloque del panel de admin que standingsLayout.
   *  Igual que fetchStandingsLayoutConfig, lectura pública sin sesión. */
  function fetchStandingsTextureConfig() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "config", "standingsTexture")); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }

  /** Diseño de la card del equipo favorito en Classificació (config/
   *  favCardStyle — {style: "1"|"3"|"4"|"5"}), editado desde el mismo bloque
   *  del panel de admin. Igual que fetchStandingsTextureConfig, lectura
   *  pública sin sesión. */
  function fetchFavCardStyleConfig() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "config", "favCardStyle")); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }

  /** Posicions/mides/colors lliures de cada element de la targeta del
   *  favorit (editor de l'admin), un objecte per estil ("1"/"3"/"4"/"5")
   *  amb un sub-objecte per element ("crest"/"name"/"stat_pj"/...) — mateix
   *  patró que fetchFavCardStyleConfig. */
  function fetchFavCardLayoutConfig() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "config", "favCardLayout")); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }

  /** Escudos correctos encontrados a mano (panel de admin) o confirmados por
   *  un usuario para su propio equipo favorito cuando la FCF no tiene escudo
   *  para ese equipo (config/escudoOverrides, una clave por nombre de equipo
   *  normalizado). Igual que fetchThemeOverrides, lectura pública sin sesión. */
  function fetchEscudoOverrides() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "config", "escudoOverrides")); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }

  /** Guarda (merge) el escudo confirmado para un equipo en
   *  config/escudoOverrides — requiere sesión (igual que pushUserData), por
   *  eso pasa por initFirestoreSync() en vez de initDbOnly(). Lo llaman tanto
   *  el panel de admin como, para su propio equipo favorito, un usuario
   *  normal de la app (la única escritura de datos compartidos que hace un
   *  usuario no-admin en todo el proyecto). */
  function saveEscudoOverride(teamKey, escudoUrl) {
    if (!FIRESTORE_ENABLED) return Promise.resolve();
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      var ref = dbMod.doc(_db, "config", "escudoOverrides");
      var data = {};
      data[teamKey] = escudoUrl;
      return withPermissionRetry(function () { return dbMod.setDoc(ref, data, { merge: true }); });
    });
  }

  /** Registro de ligas que sigue al menos un usuario (colección leagues/,
   *  un doc por liga con id = league.key). No cubrimos todas las ligas que
   *  existen en la FCF — solo las que alguien ha añadido de verdad — así
   *  que cada addFavorite() de app.js llama a esto para apuntarla aquí. El
   *  panel de admin usa esta lista para saber qué ligas escanear en busca
   *  de equipos sin escudo (ver "Escuts pendents"), en vez de tener que
   *  adivinar o pedirle a cada usuario sus datos. Requiere sesión, igual
   *  que saveEscudoOverride; es un merge así que dos usuarios añadiendo la
   *  misma liga no chocan entre sí.
   *
   *  Además de los metadatos de la liga, deja constancia de que ESTE
   *  usuario (_uid) la sigue en leagues/{key}/followers/{uid} — un doc por
   *  usuario, escritura idempotente (repetirla no duplica nada). Es lo que
   *  usa unregisterFollowedLeague() para saber si, al quitarla alguien de
   *  favoritas, queda alguien más siguiéndola antes de dar de baja la liga
   *  entera. */
  function registerFollowedLeague(league) {
    if (!FIRESTORE_ENABLED || !league || !league.key) return Promise.resolve();
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      var ref = dbMod.doc(_db, "leagues", league.key);
      var data = {
        grupId: league.grupId || "", temporadaId: league.temporadaId || "",
        competicioId: league.competicioId || "", disciplinaId: league.disciplinaId || "",
        temporadaLabel: league.temporadaLabel || "", competicioLabel: league.competicioLabel || "",
        grupLabel: league.grupLabel || "", disciplinaLabel: league.disciplinaLabel || "",
        updatedAt: dbMod.serverTimestamp()
      };
      var followerRef = dbMod.doc(_db, "leagues", league.key, "followers", _uid);
      return withPermissionRetry(function () {
        return Promise.all([
          dbMod.setDoc(ref, data, { merge: true }),
          dbMod.setDoc(followerRef, { at: dbMod.serverTimestamp() })
        ]);
      });
    });
  }
  /** Contraparte de registerFollowedLeague(): se llama al borrar una liga de
   *  favoritas. Borra la marca de "este usuario la sigue" y cuenta de
   *  verdad (getCountFromServer, sin necesidad de leer todos los docs) a
   *  cuántos usuarios le queda esa liga en followers/ — si a nadie, borra
   *  también leagues/{key}. Al depender de un conteo real en vez de un
   *  contador de más/menos, no hay forma de que se desincronice aunque dos
   *  personas la quiten a la vez, ni falta ninguna transacción. */
  function unregisterFollowedLeague(leagueKey) {
    if (!FIRESTORE_ENABLED || !leagueKey) return Promise.resolve();
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      var followerRef = dbMod.doc(_db, "leagues", leagueKey, "followers", _uid);
      var followersCol = dbMod.collection(_db, "leagues", leagueKey, "followers");
      return withPermissionRetry(function () {
        return dbMod.deleteDoc(followerRef).then(function () {
          return dbMod.getCountFromServer(followersCol);
        }).then(function (countSnap) {
          if (countSnap.data().count > 0) return;
          return dbMod.deleteDoc(dbMod.doc(_db, "leagues", leagueKey));
        });
      });
    });
  }

  /** Caché compartida de "a qué liga real pertenece cada equipo de un club"
   *  (modal "Equips del club", ver resolveAllClubTeams en app.js) —
   *  lectura pública sin sesión, igual que fetchAppDefaults/
   *  fetchEscudoOverrides: el modal la consulta nada más abrirse, antes de
   *  intentar nada por su cuenta. */
  function fetchClubTeamsCache(clubId) {
    if (!FIRESTORE_ENABLED || !clubId) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "clubTeamsCache", String(clubId))); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }
  /** Guarda (sustituye entero, no merge: es un resultado calculado de cero
   *  cada vez, no un conjunto de claves independientes) el resultado de
   *  resolveAllClubTeams() para que el siguiente que abra el mismo enlace
   *  no tenga que repetir las decenas de peticiones a fcf.cat — requiere
   *  sesión (igual que saveEscudoOverride), pero cualquier usuario normal
   *  puede escribir aquí, no solo el admin: quien primero abre un enlace de
   *  club "calienta" la caché para todos los que lo abran después. */
  function saveClubTeamsCache(clubId, data) {
    if (!FIRESTORE_ENABLED || !clubId) return Promise.resolve();
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      var ref = dbMod.doc(_db, "clubTeamsCache", String(clubId));
      return withPermissionRetry(function () { return dbMod.setDoc(ref, data); });
    }).catch(function () {});
  }

  /** Enlaces cortos para compartir una liga (shareLeague en app.js):
   *  colección shareLinks/{code}, un doc por enlace con id = código de 5
   *  caracteres. Antes el enlace llevaba todo el payload de la liga
   *  codificado en base64 dentro de la propia URL (kilométrico e
   *  ilegible); ahora se guarda una vez aquí y solo se comparte el código.
   *  32^5 ≈ 33M combinaciones posibles — de sobra para el volumen de esta
   *  app — pero por si acaso ya existe (alguien más lo generó justo antes),
   *  se reintenta una vez antes de rendirse; no hace falta más, ni merece
   *  la pena una transacción para esto. Requiere sesión (igual que
   *  registerFollowedLeague): solo escribe quien comparte, cualquiera
   *  (incluida una sesión anónima) puede crear uno. */
  var SHARE_CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // sin 0/O/1/I/L, para que sea fácil de leer si alguien lo escribe a mano
  function randomShareCode() {
    var s = "";
    for (var i = 0; i < 5; i++) s += SHARE_CODE_CHARS.charAt(Math.floor(Math.random() * SHARE_CODE_CHARS.length));
    return s;
  }
  function createShareLink(payload) {
    if (!FIRESTORE_ENABLED) return Promise.reject(new Error("Firestore desactivado"));
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      function attempt(triesLeft) {
        var code = randomShareCode();
        var ref = dbMod.doc(_db, "shareLinks", code);
        return dbMod.getDoc(ref).then(function (snap) {
          if (snap.exists() && triesLeft > 0) return attempt(triesLeft - 1);
          var data = {
            temporadaId: payload.temporadaId || "", temporadaLabel: payload.temporadaLabel || "",
            disciplinaId: payload.disciplinaId || "", disciplinaLabel: payload.disciplinaLabel || "",
            competicioId: payload.competicioId || "", competicioLabel: payload.competicioLabel || "",
            grupId: payload.grupId || "", grupLabel: payload.grupLabel || "",
            createdAt: dbMod.serverTimestamp()
          };
          return dbMod.setDoc(ref, data).then(function () { return code; });
        });
      }
      return withPermissionRetry(function () { return attempt(1); });
    });
  }
  /** Lectura pública sin sesión (igual que fetchAppDefaults): quien abre un
   *  enlace compartido por primera vez todavía no se ha autenticado en
   *  nada, y no tiene sentido obligarle a esperar un signInAnonymously()
   *  solo para leer un código que no es sensible. */
  function resolveShareLink(code) {
    if (!FIRESTORE_ENABLED || !code) return Promise.resolve(null);
    return initDbOnly().then(function (db) {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js")
        .then(function (dbMod) { return dbMod.getDoc(dbMod.doc(db, "shareLinks", code)); });
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    }).catch(function () { return null; });
  }

  /** Mensaje libre de un usuario al admin (colección messages/, un doc por
   *  mensaje con id autogenerado vía addDoc — a diferencia del resto de
   *  colecciones de este archivo, aquí no hay una clave natural que
   *  reutilizar). Requiere sesión, igual que saveEscudoOverride. La lectura
   *  queda restringida al login real de admin en las reglas de seguridad
   *  (distinguiendo por sign_in_provider, ver comentario de reglas más
   *  arriba) — cualquier usuario, incluida una sesión anónima, puede
   *  escribir, pero no leer los mensajes de los demás. */
  function sendMessageToAdmin(text) {
    if (!FIRESTORE_ENABLED) return Promise.reject(new Error("Firestore desactivado"));
    var trimmed = (text || "").trim().slice(0, 1000);
    if (!trimmed) return Promise.reject(new Error("Mensaje vacío"));
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      var user = readJSON(LS_KEYS.user) || {};
      var data = {
        text: trimmed,
        userId: _uid,
        userEmail: user.email || "",
        userName: user.userName || "",
        read: false,
        createdAt: dbMod.serverTimestamp()
      };
      return withPermissionRetry(function () { return dbMod.addDoc(dbMod.collection(_db, "messages"), data); });
    });
  }

  /** Descarga el documento del usuario (para restaurar en un dispositivo
   *  nuevo cuando el usuario se identifique con el mismo email). */
  function pullUserData() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      var ref = dbMod.doc(_db, "users", _uid);
      return dbMod.getDoc(ref);
    }).then(function (snap) {
      return snap && snap.exists() ? snap.data() : null;
    });
  }

  /** Comprueba si el panel de admin ha marcado a este usuario para recibir
   *  la invitación amistosa a registrarse (users/{uid}.adminInvitePending,
   *  ver botón "Convidar a registrar-se" en el detalle de usuario de
   *  admin.html) y, si es así, la borra en el mismo viaje para que no
   *  vuelva a aparecer en la próxima visita — un aviso de una sola vez,
   *  igual que el push automático por visitas (ver
   *  checkAdminInviteThenMaybePrompt en app.js). Resuelve a true/false,
   *  nunca rechaza: si falla (sin conexión, reglas, etc.) se trata como
   *  "no hay invitación" y la app sigue con su lógica normal. */
  function pullAdminInvite() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(false);
    return initFirestoreSync().then(function () {
      return import("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-firestore.js");
    }).then(function (dbMod) {
      var ref = dbMod.doc(_db, "users", _uid);
      return dbMod.getDoc(ref).then(function (snap) {
        if (!snap.exists() || !snap.data().adminInvitePending) return false;
        return withPermissionRetry(function () {
          return dbMod.setDoc(ref, { adminInvitePending: false }, { merge: true });
        }).then(function () { return true; });
      });
    }).catch(function () { return false; });
  }

  window.NouFutbolCATSync = {
    ENABLED: FIRESTORE_ENABLED,
    resolveUserId: resolveUserId,
    collectLocalData: collectLocalData,
    initFirestoreSync: initFirestoreSync,
    pushUserData: pushUserData,
    pullUserData: pullUserData,
    pullAdminInvite: pullAdminInvite,
    fetchAppDefaults: fetchAppDefaults,
    fetchMilestonesConfig: fetchMilestonesConfig,
    fetchThemeOverrides: fetchThemeOverrides,
    fetchStandingsLayoutConfig: fetchStandingsLayoutConfig,
    fetchStandingsTextureConfig: fetchStandingsTextureConfig,
    fetchFavCardStyleConfig: fetchFavCardStyleConfig,
    fetchFavCardLayoutConfig: fetchFavCardLayoutConfig,
    fetchEscudoOverrides: fetchEscudoOverrides,
    saveEscudoOverride: saveEscudoOverride,
    registerFollowedLeague: registerFollowedLeague,
    unregisterFollowedLeague: unregisterFollowedLeague,
    fetchClubTeamsCache: fetchClubTeamsCache,
    saveClubTeamsCache: saveClubTeamsCache,
    sendMessageToAdmin: sendMessageToAdmin,
    createShareLink: createShareLink,
    resolveShareLink: resolveShareLink
  };
})();
