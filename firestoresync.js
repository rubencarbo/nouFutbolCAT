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
 *          }
 *        }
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

  var FIREBASE_CONFIG = {
    apiKey: "AIzaSyAXAYvCQ-XS0x5JmJwzXFcIAV8kKGcCm-Q",
    authDomain: "noufutbolcat.firebaseapp.com",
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
        avatarUrl: user.avatarUrl || "",
        favoriteTeam: user.favoriteTeam || "",
        favoriteTeamEscudo: user.favoriteTeamEscudo || ""
      },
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

  function loadFirebaseModules() {
    var base = "https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/";
    return Promise.all([
      import(base + "firebase-app.js"),
      import(base + "firebase-auth.js"),
      import(base + "firebase-firestore.js")
    ]);
  }

  /** Inicializa Firebase, inicia sesión anónima SIEMPRE (haya email o no) y
   *  deja la conexión lista para pushUserData()/pullUserData(). Se puede
   *  llamar varias veces sin problema (solo inicializa la primera vez).
   *
   *  IMPORTANTE: antes esto solo hacía signInAnonymously() cuando no había
   *  email, y usaba el email tal cual como docId cuando sí lo había. Eso
   *  dejaba a esos usuarios sin sesión (request.auth == null en Firestore),
   *  así que TODAS sus escrituras se rechazaban por permisos y nada se
   *  guardaba en la base de datos — sin ningún error visible para el
   *  usuario, solo un console.warn silencioso. Iniciar sesión anónima
   *  siempre soluciona eso: el documento se sigue guardando con el email
   *  como docId (identificador legible), pero ya hay un usuario autenticado
   *  detrás de la escritura. */
  function initFirestoreSync() {
    if (!FIRESTORE_ENABLED) return Promise.resolve(null);
    if (_db) return Promise.resolve(_db);

    return loadFirebaseModules().then(function (mods) {
      var appMod = mods[0], authMod = mods[1], dbMod = mods[2];
      _firebaseApp = appMod.initializeApp(FIREBASE_CONFIG);
      _auth = authMod.getAuth(_firebaseApp);
      _db = dbMod.getFirestore(_firebaseApp);

      var resolved = resolveUserId();
      _uid = resolved.id;
      return authMod.signInAnonymously(_auth).then(function () {
        return _db;
      });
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
      return dbMod.setDoc(ref, data, { merge: true });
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
        _dbReadOnly = dbMod.getFirestore(_firebaseApp);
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

  window.NouFutbolCATSync = {
    ENABLED: FIRESTORE_ENABLED,
    resolveUserId: resolveUserId,
    collectLocalData: collectLocalData,
    initFirestoreSync: initFirestoreSync,
    pushUserData: pushUserData,
    pullUserData: pullUserData,
    fetchAppDefaults: fetchAppDefaults,
    fetchMilestonesConfig: fetchMilestonesConfig,
    fetchThemeOverrides: fetchThemeOverrides
  };
})();
