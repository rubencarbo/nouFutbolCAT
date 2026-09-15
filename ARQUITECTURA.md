# nouFutbolCAT — Documentación técnica

Este documento describe la arquitectura completa de **nouFutbolCAT**, una PWA de resultados y clasificaciones de fútbol catalán (datos de la Federació Catalana de Futbol, fcf.cat). Está escrito para que cualquier programador que se incorpore al proyecto pueda entenderlo de principio a fin sin tener que hacer arqueología del código.

Fecha de referencia de este documento: la app está desplegada en `https://noufutbolcat.web.app`, proyecto de Firebase `noufutbolcat`.

---

## 1. Filosofía del proyecto y decisiones de partida

- **Sin build step.** No hay Webpack, Vite, npm scripts de compilación ni transpilado. Cada archivo `.html`/`.js` se sirve tal cual desde Firebase Hosting. Vue 3 se carga desde CDN (`unpkg.com/vue@3/dist/vue.global.prod.js`) como script clásico, y el propio SDK de Firebase se carga con `import()` dinámico de módulos ES servidos por Google (`https://www.gstatic.com/firebasejs/...`). Esto es una decisión deliberada: simplicidad de despliegue (`firebase deploy` y ya) a cambio de renunciar a un sistema de módulos/bundling propio.
- **JavaScript "de toda la vida", no moderno.** Todo el código usa `var`, `function` con nombre y callbacks/`.then()` en vez de `let`/`const`/arrow functions/`async`-`await`. Esto también es deliberado (compatibilidad amplia sin transpilar) — sé consistente con este estilo si tocas el código.
- **Vue 3 con Options-less `setup()`**, montado directamente sobre `#app` (o `#admin-app` en el panel de administración). No hay Single File Components, todo vive en el `<template>` inline del HTML y en el `<script>` de `app.js`/`admin.html`.
- **Firestore como única base de datos**, con reglas de seguridad deliberadamente permisivas para un proyecto en esta fase (ver §5). Todo usuario de la app pública se autentica de forma **anónima** con Firebase Auth (nunca se le pide registrarse); el panel de administración usa **Email/contraseña real**. Esta distinción de proveedor de login es la base de cómo se protegen los datos sensibles (ver §5.4).
- **Nunca se adivina el comportamiento de fcf.cat.** La API de la FCF no es oficial ni está documentada — su forma se ha ido descubriendo por prueba y error. Cuando algo relacionado con fcf.cat falle, no asumas cómo se comporta: pide una respuesta real (HTML o JSON) antes de tocar el código que la interpreta.

---

## 2. Estructura de archivos

```
/
├── index.html            App pública (usuario final) — Vue app, monta en #app
├── app.js                Toda la lógica de la app pública (setup() de Vue)
├── estilos.css           CSS de toda la app (pública + admin comparten archivo)
├── firestore-sync.js     Capa de acceso a Firestore, compartida por index.html
│                         (vía window.NouFutbolCATSync) — type="module"
├── admin.html            Panel de administración (Vue app propia, #admin-app)
├── admin-login.html      Pantalla de login del panel (Email/contraseña real)
├── manifest.json         Manifest PWA (instalación a pantalla de inicio)
├── firebase.json         Config de Firebase Hosting/Firestore/Functions
├── firestore.rules       Reglas de seguridad de Firestore (ver §5.4)
├── firestore.indexes.json
└── functions/
    ├── index.js          Cloud Function fcfProxy (único backend propio)
    └── package.json
```

No hay `src/`, no hay `dist/`. Lo que hay en el repo es exactamente lo que se sirve.

---

## 3. De dónde vienen los datos: fcf.cat → Cloud Function → app

fcf.cat tiene una API JSON semi-pública en `https://www.fcf.cat/api/competition/...` (temporadas, disciplinas, competicions, grups, partidos, goleadores...) pero **no envía cabeceras CORS**, así que un `fetch()` directo desde el navegador nunca puede leer la respuesta, aunque el status sea 200.

La solución es la Cloud Function **`fcfProxy`** (`functions/index.js`):

- Recibe `GET /fcfProxy?url=<url-de-fcf.cat-codificada>` desde el navegador.
- Hace la petición a fcf.cat **servidor a servidor** (ahí CORS no aplica, es solo una restricción de navegador).
- Devuelve la respuesta tal cual, con cabeceras `Access-Control-Allow-Origin: *`.
- Solo deja pasar peticiones cuyo *origin* sea exactamente `https://www.fcf.cat` (whitelist) — así no se puede usar como proxy abierto hacia cualquier URL.
- Tiene un segundo modo, `&parse=clubs`, pensado originalmente para hacer scraping del buscador de clubs de fcf.cat (`/ca/clubs?search=...`), que es una página renderizada en servidor (Next.js) — el HTML se interpreta con `node-html-parser` (`extractClubs()`) y se devuelve ya como JSON `[{id, name, escudoUrl}]`.
  - **Este modo está en el código pero NO se usa en producción.** Se comprobó que ese endpoint de fcf.cat es en realidad renderizado del lado del cliente (client-side rendering), así que un `fetch()` de servidor nunca ve los resultados — el HTML que llega está vacío de contenido real. La función de "búsqueda automática de escudos" para la que se construyó esto se abandonó a favor de una asignación manual por parte del admin (ver §7.6). El código de scraping se dejó porque no estorba, pero no confíes en él sin verificarlo de nuevo con una respuesta real.

En `app.js`, la función `fcfFetch(urlOrPath)` es el único punto de entrada para llamar a la FCF: añade el timeout (`AbortController`, 8s) y registra en consola cualquier fallo real (`console.error("[fcfFetch] ...")`) — nunca fallará en silencio. `admin.html` tiene su propia copia idéntica de esta función (duplicada a propósito, ver §9).

---

## 4. Modelo de datos local (localStorage)

Todo el estado del usuario vive primero en `localStorage` (fuente de verdad inmediata) y se sincroniza a Firestore en segundo plano, sin bloquear nunca la interfaz. Claves usadas (todas con prefijo `newfutbolcat_`):

| Clave | Contenido |
|---|---|
| `newfutbolcat_user` | `{ email, userName, avatarUrl, favoritas: [...] }` — ver forma de una liga en §7.2 |
| `newfutbolcat_prefs` | Preferencias de personalización: tema, modo día/tarde/noche, tipografía, tamaño de letra, estilo de barra de navegación, estilo del botón central, estilo de identificador de liga, `useFavoriteWallpaper`, `wallpaperOpacity` |
| `newfutbolcat_lang` | `"es"` o `"cat"` (por defecto `"cat"`) |
| `newfutbolcat_visits` | Contador total de visitas |
| `newfutbolcat_activity` | `{ daily: {fecha: nº visitas}, visits: [{date, ts, tabs}] }` — usado para calcular racha y logros |
| `newfutbolcat_onboarded` | `"1"` si ya se mostró el modal de bienvenida alguna vez |
| `newfutbolcat_streak` | Racha actual de semanas consecutivas con visita |
| `newfutbolcat_unlocks` | ids de logros (`MILESTONES`) ya desbloqueados |
| `newfutbolcat_install_dismissed` | El usuario cerró el banner de instalación PWA o ya la instaló |
| `newfutbolcat_escudo_dismiss` | `{equipoNormalizado: nºVisitaEnQueSeCerró}` — "Ahora no" al buscador de escudo (función actualmente apagada, ver §7.6) |
| `newfutbolcat_escudo_watch` | `{leagueKey: true}` — ligas cuyo equipo favorito no tenía escudo, "en observación" para el badge de Ajustes (§7.7) |
| `newfutbolcat_escudo_badge_unseen` | `"1"` mientras haya un aviso de escudo recién resuelto sin ver |
| `newfutbolcat_device_id` | UUID v4 estable por navegador, usado como id de Firestore cuando no hay email (ver §5.2) |

`app.js` es la única fuente de verdad de estas claves; `firestore-sync.js` solo las **lee** para construir el documento que sube a Firestore (`collectLocalData()`), nunca las escribe él mismo.

---

## 5. Firestore: modelo de datos, autenticación y seguridad

### 5.1 Colecciones

| Colección | Forma del documento | Quién escribe | Quién lee |
|---|---|---|---|
| `users/{id}` | Ver `collectLocalData()` en firestore-sync.js: `profile`, `favoritas`, `prefs`, `lang`, `onboarded`, `visits`, `activity`, `streak`, `unlocks`, `updatedAt` | Cualquier usuario (su propio documento) | Cualquier sesión autenticada (incl. anónima) — usado por el admin para estadísticas |
| `config/appDefaults` | Valores por defecto de personalización para usuarios nuevos (tema, modo, tipografía...) | Solo admin.html | Público (sin sesión) |
| `config/milestones` | `{milestoneId: boolean}` — logros desactivados por el admin | Solo admin.html | Público |
| `config/themeOverrides` | Un doc con clave `"temaId\|modo"` por cada combinación retocada en el editor visual de temas | Solo admin.html | Público |
| `config/escudoOverrides` | Un doc con clave = `normalizeTeamName(nombreEquipo)` → URL del escudo corregido a mano | admin.html y, para su propio equipo favorito, cualquier usuario | Público |
| `leagues/{leagueKey}` | Metadatos de una liga que al menos un usuario sigue (temporada/disciplina/competició/grup, con sus etiquetas) | Cualquier usuario que añade esa liga (merge) | Público — el admin la usa para saber qué ligas escanear en busca de equipos sin escudo |
| `messages/{id}` | `{text, userId, userEmail, userName, read, createdAt}` — mensajes de contacto al admin | Cualquier usuario (`create` únicamente) | **Solo admin.html** (login real con contraseña) |
| `shareLinks/{code}` | Payload de una liga compartida (temporada/disciplina/competició/grup), id = código de 5 caracteres | Cualquier usuario que comparte una liga | Público |

`leagueKey` tiene siempre la forma `temporadaId-competicioId-grupId`.

### 5.2 Qué id de documento usa cada usuario (`users/{id}`)

`resolveUserId()` en `firestore-sync.js`:
- Si el usuario ha escrito un email válido en Ajustes → ese email normalizado es el id (legible, útil para atención al usuario).
- Si no → un UUID propio guardado en `newfutbolcat_device_id` (**no** es un fingerprint de hardware).

**Migración anónimo → email:** la primera visita de un usuario nuevo crea `users/{deviceId}` (aún no hay email). En cuanto añade un email válido, la siguiente carga de página resuelve `users/{email}` — un documento *distinto*. `initFirestoreSync()` detecta este caso (`resolved.kind === "email"`) y llama a `migrateAnonymousDocIfAny()`, que fusiona el contenido del documento anónimo en el nuevo y borra el antiguo. Es idempotente: en cuanto el documento anónimo desaparece, las siguientes cargas no encuentran nada que migrar.

### 5.3 Autenticación

- **App pública (`index.html`):** siempre `signInAnonymously()`, tenga o no email el usuario. El email es solo el *id del documento*, nunca reemplaza la necesidad de autenticación — así se evita que las escrituras se rechacen por `request.auth == null`.
- **Panel de admin (`admin.html`/`admin-login.html`):** `signInWithEmailAndPassword()`, con una cuenta real gestionada desde Firebase Console → Authentication. `admin.html` comprueba en `onAuthStateChanged` que el usuario **no** sea anónimo (`user.isAnonymous`) antes de mostrar el panel — si lo es (p. ej. una sesión anónima de la app pública que quedó persistida en el mismo navegador/origen), redirige a `admin-login.html` en vez de dejar pasar.
- **`authDomain` debe apuntar al dominio real de Hosting** (`noufutbolcat.web.app`), no al `.firebaseapp.com` por defecto. Firebase Auth usa un iframe oculto en ese dominio para varias operaciones internas; si no coincide con el dominio real de la app, el navegador lo trata como almacenamiento de tercero y lo bloquea (`Partitioned cookie or storage access...` en consola, seguido de `auth/network-request-failed`). Firebase Hosting sirve las rutas `/__/auth/*` automáticamente en cualquier dominio conectado al proyecto, así que basta con apuntar `authDomain` ahí — pero comprueba que ese dominio esté en Firebase Console → Authentication → Settings → Authorized domains.

### 5.4 Reglas de seguridad completas

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null;
    }
    match /config/{doc} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    match /leagues/{leagueKey} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    match /messages/{messageId} {
      allow create: if request.auth != null;
      allow read, update, delete: if request.auth != null
        && request.auth.token.firebase.sign_in_provider == 'password';
    }
    match /shareLinks/{code} {
      allow read: if true;
      allow create: if request.auth != null;
    }
  }
}
```

Puntos importantes:
- **`request.auth != null` basta como "quien sea"** para la mayoría de colecciones: cualquier sesión, incluida una anónima, puede leer/escribir `users/*` y escribir en `config/*`/`leagues/*`. Es una seguridad deliberadamente laxa para esta fase del proyecto (sin backend propio) — no aísla los datos de un usuario de otro. El día que haga falta más seguridad real, hay que sustituir la identidad anónima por autenticación real (email/contraseña o Google) y usar `request.auth.uid == userId`.
- **`messages/` es la única colección con una regla que distingue "es el admin" de "es un usuario cualquiera"**, usando `request.auth.token.firebase.sign_in_provider == 'password'` — funciona porque `admin.html`/`admin-login.html` son los únicos puntos del proyecto que usan ese proveedor de login. No hace falta guardar ningún email de admin a fuego en las reglas.
- **`config/*`, `leagues/*` y `shareLinks/*` tienen lectura pública sin sesión** (`allow read: if true`) porque un visitante que abre la app por primera vez, o alguien que abre un enlace compartido, todavía no se ha autenticado en nada cuando hace falta leerlos — obligarle a esperar un `signInAnonymously()` solo para una lectura no sensible sería un coste innecesario. `initDbOnly()` en `firestore-sync.js` es el camino de lectura pública (sin login), separado de `initFirestoreSync()` (que sí inicia sesión, para las escrituras).

---

## 6. `firestore-sync.js`: capa de acceso a datos

Se carga como `<script type="module" src="./firestore-sync.js">` **antes** de `app.js` en `index.html` — pero al ser un módulo ES, el navegador lo difiere y ejecuta *después* del script clásico `app.js`. Por eso `app.js` nunca asume que `window.NouFutbolCATSync` ya existe: usa el helper `whenSyncReady(cb)`, que hace un poll corto (cada 50ms, hasta ~5s) esperando a que aparezca, y si se agota el tiempo llama al callback con `null` en vez de quedarse esperando para siempre.

Cada función pública expuesta en `window.NouFutbolCATSync` sigue el mismo patrón: comprobar `FIRESTORE_ENABLED`, inicializar (`initFirestoreSync()` si necesita sesión, `initDbOnly()` si es lectura pública), importar dinámicamente `firebase-firestore.js`, hacer la operación y devolver una promesa. Todas las llamadas desde `app.js`/`admin.html` van también guardadas tras un `typeof sync.metodo !== "function"` — así, si se despliega una versión de `firestore-sync.js` más antigua que el `app.js` que la usa (desfase entre archivos subidos), no se lanza un `TypeError` sin capturar que rompa la consola.

`admin.html` **no** usa `firestore-sync.js** — tiene su propia inicialización de Firebase independiente (con `signInWithEmailAndPassword` en vez de anónimo) y expone sus propios métodos en `window.__adminDb` (ver §9).

---

## 7. Funcionalidades de la app pública

### 7.1 Arranque (`onMounted` en `app.js`)

Orden de arranque real (importante si tocas esta secuencia):

1. `loadPrefs()`, `applyRemoteDefaultsIfNew()` (valores por defecto del admin si es un usuario totalmente nuevo), `loadMilestonesEnabledConfig()`, `loadThemeOverrides()`, `loadEscudoOverrides()` — todas asíncronas, no bloquean.
2. `trackVisit()` (incrementa contador, calcula racha/logros) y `trackTabView()`.
3. Splash visible 2 segundos (`setTimeout`).
4. `loadUser()` — carga `favoritas`, email, nombre desde localStorage.
5. `handleJoinFromLink()` — si la URL trae `?j=CÓDIGO` (enlace compartido), resuelve el código contra Firestore (`shareLinks/`) y añade esa liga automáticamente. Es **asíncrono** (una consulta a Firestore), así que el resto del arranque espera a que termine antes de decidir si toca mostrar el modal de bienvenida — se resuelve al instante si no hay `?j=` en la URL (el caso normal).
6. Si es la primera vez (`!localStorage.getItem(ONBOARDED_KEY)`) → se muestra el modal de bienvenida.
7. `Promise.all([loadTemporadas(), loadDisciplinas()])` y, si hay favoritas, `loadLeagueData()` de la liga activa; si no, se abre la pestaña de Ajustes.

### 7.2 Ligas favoritas (multi-liga)

Un usuario puede seguir **hasta 5 ligas** a la vez. Cada liga es un objeto:

```js
{
  key,                // "{temporadaId}-{competicioId}-{grupId}"
  alias,              // nombre corto opcional puesto por el usuario
  favTeam,            // nombre del equipo favorito DE ESA liga (cada liga tiene el suyo)
  favTeamEscudo,       // URL/nombre de archivo del escudo de ese equipo favorito
  temporadaId, temporadaLabel,
  disciplinaId, disciplinaLabel,
  competicioId, competicioLabel,
  grupId, grupLabel
}
```

La "liga activa" (`activeLeagueIdx`) es la que se está viendo en Resultats/Calendari/Classificació/Golejadors. `selectLeague(idx)` cambia de liga activa y recarga sus datos (`loadLeagueData()`).

Al añadir una liga (`addFavorite()`) se llama a `registerFollowedLeague()`, que la apunta también en Firestore (`leagues/`) — así el panel de admin sabe qué ligas existen de verdad sin tener que adivinar. `loadLeagueData()` **también** vuelve a registrar la liga activa cada vez que se cargan sus datos: así las ligas que un usuario ya seguía antes de que existiera este registro se van rellenando solas la próxima vez que abre la app, sin que nadie tenga que hacer nada.

### 7.3 Pestañas: Resultats, Calendari, Classificació, Golejadors

- **Classificació:** tabla calculada en el cliente con `computeStandings(partidosByJornada)` a partir del JSON crudo de partidos de la FCF (no hay un endpoint de clasificación aparte). Reconoce y descarta las jornadas de "descanso" (equipo sin rival por número impar de equipos en el grupo) tanto por el texto del rival (`DESCANSO`/`Descans`) como por que el código de equipo venga vacío o `"0"`.
- **Resultats/Calendari:** listan los partidos de la jornada seleccionada, agrupados por día (`groupMatchesByDay`).
- **Golejadors:** independiente del estado de `loading`/`error` de partidos/clasificación a propósito — si falla, la pestaña simplemente queda vacía, sin tapar el resto de la app con el banner de error rojo.
- **Ficha de equipo** (`openTeam`, modal `.modal-sheet`): estadísticas del equipo y **"Últims partits"** — los últimos partidos *ya jugados* de ese equipo (con escudo del rival y resultado), en orden descendente desde la última jornada disputada. Importante: `partidos.value` incluye el calendario **completo** de la temporada (la FCF lo publica de antemano), con jornadas futuras a 0-0 sin jugar — `openTeam()` filtra explícitamente esas jornadas (`if (!played) continue;`) para que la lista no se llene de partidos que aún no se han disputado.

### 7.4 Escudos: sistema de resolución y overrides — la parte más delicada del código

La FCF no tiene escudo para todos los clubs, y a veces el campo del JSON **no está vacío pero apunta a una imagen rota** (404 en el propio servidor de la FCF — comprobado con casos reales: Cambrils, Prat, Reus, Tarragona). Esto ha causado más de un bug en el pasado por asumir que "campo no vacío = escudo válido".

La regla de oro, ya aplicada en **todos** los puntos de resolución de escudo: **si existe un override en `config/escudoOverrides` para ese equipo, gana siempre — aunque el campo de la FCF ya tenga "algo".** Un override solo lo añade un admin (o el propio usuario para su equipo favorito) cuando ya sabe que la FCF va mal para ese equipo, así que nunca debe perder frente al dato "roto pero no vacío" de la FCF.

Puntos donde se resuelve un escudo, todos con esta misma prioridad:

- **`badgeUrl(escudo, name)`** (app.js): la función central, usada en *todos* los sitios donde se pinta un escudo (clasificación, resultados, calendario, goleadores, fichas, actas...). Mira el override primero; si no hay, usa el campo de la FCF; si tampoco hay nada, genera una insignia con las iniciales del club y un color determinista (`initialsDataUri`) — nunca deja un hueco vacío.
- **`overrideEscudoFor(name)`**: busca en `config/escudoOverrides` por `normalizeTeamName(name)` exacto y, si no hay coincidencia exacta, por coincidencia parcial en ambos sentidos (`indexOf`) — necesario porque el usuario escribe el nombre de su equipo favorito a mano y puede no coincidir con el nombre completo oficial de la FCF (p. ej. "Cambrils" vs "Fundació UCF Cambrils A").
- **`findEscudoForTeamInLeague(league, teamName)`**: usado para rellenar `favTeamEscudo` de una liga — mira el override primero, luego standings/partidos de la liga activa, luego el directorio de equipos de esa liga.
- **`backfillMissingEscudos()`**: repasa la tabla de clasificación ya calculada y rellena escudos que faltan — override primero, luego otras fuentes ya cargadas (goleadores, directorio de equipos).

**`selectFavTeamSuggestion(tm)`** (autocompletar al escribir el equipo favorito) también cae a `overrideEscudoFor()` si la sugerencia en sí no trae escudo — si no, elegir de la lista un equipo recién arreglado por el admin se seguía guardando sin escudo.

### 7.5 Fondo de pantalla con el escudo del equipo favorito

`favoriteWallpaperUrl` (computed): si el interruptor está activado, muestra el escudo del equipo favorito de la liga que se está viendo **ahora mismo** (`activeLeague`) — y solo de esa. **No hay fallback a otra liga**: si la liga activa no tiene equipo favorito o no se le ha encontrado escudo, no se muestra ningún fondo, aunque otra liga seguida sí tenga uno. (Antes sí había ese fallback "prestado"; se quitó a petición explícita: cada liga debe mostrar solo lo suyo.)

El desenfoque del fondo (`wallpaperBlurPx`) se recalcula según la resolución real de la imagen cargada — los escudos de la FCF vienen en tamaños muy dispares, así que uno pequeño se difumina más al ampliarlo que uno ya grande.

### 7.6 Buscador de escudos — DESACTIVADO en la app pública

`ESCUDO_SEARCH_FEATURE_ENABLED = false` en `app.js`. La UI y la lógica siguen en el código (modal `escudoSearchModalOpen`, `checkFavoriteEscudoMissing()`, `confirmSearchEscudo()`...) pero ocultas — se apagó porque el buscador (vía `&parse=clubs` del proxy) no funciona de verdad, ver §3. **No la reactives sin arreglar antes el scraping**, o sin sustituirla por otra fuente real. La corrección de escudos que sí funciona hoy es 100% manual desde el panel de admin (§9.5).

### 7.7 Badge de "escudo encontrado" en Ajustes

Cuando el equipo favorito de una liga no tiene escudo, esa liga queda "en observación" (`newfutbolcat_escudo_watch`). Si más tarde (normalmente porque el admin añadió un override) se le encuentra escudo, se enciende un punto rojo en el icono de Ajustes de la barra de navegación (`escudoBadgeUnseen`). Se apaga (`markEscudoBadgeSeen()`) al entrar en Ajustes.

Dos casos que causaron bugs reales y ya están cubiertos:
- Si el usuario ya está en Ajustes en el momento en que se resuelve el escudo, el aviso se da por visto al instante (antes solo se apagaba al *cambiar* a esa pestaña, nunca si ya estabas en ella).
- Al limpiar o cambiar el equipo favorito de una liga (`clearFavTeamEdit`, `selectFavTeamSuggestion`), hay que llamar a `refreshLeagueFavoriteEscudos()` para sacar esa liga de la lista de observación — si no, una liga arreglada hace tiempo podía "reabrir" el aviso sin ningún motivo real la próxima vez que se recalculaban los escudos.

### 7.8 Compartir una liga (enlace corto)

`shareLeague(league)`: guarda el payload de la liga (temporada/disciplina/competició/grup con sus etiquetas) en `shareLinks/{code}` de Firestore, con un código de 5 caracteres alfanuméricos (sin `0/O/1/I/L`, para que sea fácil de leer o escribir a mano). El enlace resultante es `https://noufutbolcat.web.app/?j=XXXXX` — corto a propósito, para compartir por WhatsApp sin que quede una URL kilométrica en base64 (diseño anterior, descartado).

`navigator.share()` en móvil (panel nativo de compartir); `navigator.clipboard.writeText()` en escritorio.

Al abrir el enlace, `handleJoinFromLink()` resuelve el código contra Firestore y añade la liga automáticamente — sin que quien lo abre tenga que rellenar ningún desplegable. Si ya sigue esa liga, simplemente la selecciona. Si ya tiene 5 ligas, muestra el aviso de máximo alcanzado.

### 7.9 Contacto con el admin

Ajustes → "Contacta amb nosaltres" abre un modal con un textarea (máx. 1000 caracteres) que escribe en `messages/` (ver §5.1). No es un envío en segundo plano silencioso como el resto de la sincronización: si falla, se le avisa al usuario de verdad (reutilizando el modal genérico de alerta, `error.value`).

### 7.10 Fidelización / logros (`MILESTONES`)

Sistema de racha de **semanas** consecutivas con al menos una visita (no días — el fútbol se juega sobre todo en fin de semana) y de visitas totales. Cada logro desbloquea una opción de personalización que ya existe (un tema, un estilo de identificador de liga, un estilo de botón central) — no hay assets nuevos que mantener. La sección solo se muestra a partir de la 5ª visita (`LOYALTY_REVEAL_VISITS`). El admin puede desactivar logros concretos del catálogo desde `config/milestones`.

### 7.11 Personalización y temas

6 temas de color (`THEMES`), 3 modos (día/tarde/noche), 10 tipografías, 4 tamaños de letra, 2 estilos de barra de navegación (píldora/recorte), 3 estilos de botón central, 3 estilos de identificador de liga (letras/números/símbolos). Todo se aplica con variables CSS (`--accent`, `--font-family`, `--font-scale`...) recalculadas en `applyTheme()`/`applyFontPrefs()` — ningún componente tiene colores/tamaños fijos.

Los colores de las etiquetas de cada liga (`leagueColor(f)`) se asignan por **posición** en la lista de favoritas (no por hash), para garantizar que dos ligas nunca compartan color por casualidad — con el máximo de 5 ligas permitidas, siempre hay 5 colores distintos de una paleta de 8.

### 7.12 Internacionalización

Objeto `i18n = { es: {...}, cat: {...} }` en `app.js`, con las mismas claves en ambos idiomas. `t` es un `computed` sobre `i18n[lang.value]`. Catalán es el idioma por defecto. No hay ningún sistema de extracción/build de traducciones — añadir una clave nueva significa añadirla a mano en los dos bloques.

### 7.13 PWA / instalación

`manifest.json` + banner de instalación (`beforeinstallprompt` en Android/desktop; instrucciones manuales en 3 pasos para iOS, que no soporta ese evento). Sin Service Worker — no hay caché offline, cada carga pide los archivos de verdad a Hosting.

---

## 8. Cloud Function `fcfProxy`

Ver §3 para el detalle funcional. Notas de despliegue:
- Región `europe-west1`, `maxInstances: 10`.
- Dependencia `node-html-parser` (para el modo `parse=clubs`, actualmente sin uso real en producción).
- No requiere ninguna variable de entorno ni secreto — no habla con Firestore ni con Auth, es un puro *pass-through* HTTP hacia `www.fcf.cat`.

---

## 9. Panel de administración (`admin.html` + `admin-login.html`)

Acceso: `admin-login.html` → `signInWithEmailAndPassword` → redirige a `admin.html`. `admin.html` comprueba la sesión con `onAuthStateChanged` antes de mostrar nada (`body { visibility: hidden }` hasta confirmar), y expone `window.__adminDb` con los métodos de acceso a Firestore **solo después** de confirmar que hay una sesión real de contraseña (no anónima) — ver §5.3 para por qué este orden importa.

`admin.html` **no reutiliza `firestore-sync.js`**: tiene su propia inicialización de Firebase y sus propias copias de varias funciones auxiliares de `app.js` (`normalizeTeamName`, `fcfFetch` con timeout, etc.) — duplicadas a propósito, porque son dos archivos independientes sin ningún sistema de módulos compartido entre ellos.

Todas las secciones del panel son desplegables independientes (`sectionsOpen`), cerradas por defecto:

1. **Missatges d'usuaris** — mensajes de `messages/` (§5.1, §7.9), agrupados en una conversación por usuario (mismo `userId`/`userEmail`). Un mensaje **ya leído** con más de un mes se borra solo la próxima vez que el admin abre el panel (`listMessages()` en `window.__adminDb`) — no hay ningún cron ni Cloud Function programada en este proyecto, así que la limpieza es oportunista, al leer. Un badge rojo pulsante en la barra superior avisa del nº de mensajes sin leer.
2. **Estadístiques de visites** — agregadas a partir de `users/*` (visitas totales, usuarios con email, gráfico de últimos 7 días, ranking de usuarios más activos).
3. **Editor de temes** — editor visual a pantalla completa: toca cualquier parte de una clasificación de mentira para elegir qué variable CSS (`--bg`, `--accent`, `--text`...) retocar, con selector de color HSV propio. Guarda en `config/themeOverrides`.
4. **Fidelització** — activar/desactivar logros del catálogo (`config/milestones`).
5. **Valors per defecte per a usuaris nous** — lo que verá cualquier usuario que abra la app por primera vez sin haber tocado nada (`config/appDefaults`): tema, modo, tipografía, tamaño, estilo de nav/botón/tag, idioma.
6. **Escuts pendents** — el corazón de la corrección manual de escudos:
   - Escanea **todas** las ligas de `leagues/` (no todas las ligas que existen en la FCF, solo las que algún usuario sigue de verdad).
   - Para cada equipo de cada liga, detecta un escudo pendiente de dos formas: (a) el campo de la FCF viene vacío, o (b) el campo **no** viene vacío pero la imagen que apunta da error al cargar de verdad (`checkImageLoads()`, usando `new Image()` en vez de `fetch()` — así no hace falta pasar por el proxy ni lidiar con CORS para esta comprobación). El segundo caso es el que descubrió los bugs de Cambrils/Prat.
   - El admin asigna la URL del escudo correcto a mano (pegando el enlace, con ayuda de enlaces directos a Google Imágenes/fcf.cat para buscarlo) — **no** hay ningún buscador automático (ver §7.6 sobre por qué se abandonó).
   - Guarda en `config/escudoOverrides`.

---

## 10. Cómo desplegar

```
firebase deploy --only hosting              # index.html, app.js, admin.html, estilos.css, etc.
firebase deploy --only functions            # solo si tocas functions/index.js
firebase deploy --only firestore:rules      # solo si tocas firestore.rules
```

No hay paso de build antes del deploy — lo que hay en los archivos es lo que se sirve.

---

## 11. Cómo se ha probado cada cambio durante el desarrollo

Este proyecto no tiene un framework de tests automatizados instalado en el repo, pero **todas las funcionalidades y arreglos de este proyecto se han verificado con Playwright antes de darlos por buenos**, con un patrón reutilizado:

1. En un directorio temporal (nunca dentro del repo): `npm install vue@3 playwright --no-save`.
2. Tres módulos ES "falsos" que sustituyen al SDK real de Firebase vía interceptación de rutas de Playwright (`page.route`):
   - `fake-firebase-app.js` — `initializeApp()` trivial.
   - `fake-firebase-auth.js` — `signInAnonymously()` (variante app pública) o `fake-firebase-auth-admin.js` con `onAuthStateChanged`/`signInWithEmailAndPassword` (variante admin).
   - `fake-firebase-firestore.js` — un almacén en memoria (`window.__FAKE_FS`, clave `"colección/id"`) con `doc/getDoc/setDoc/getDocs/collection/addDoc/deleteDoc/serverTimestamp` genéricos. Cuando hace falta que sobreviva a un `page.reload()` o a una nueva pestaña del mismo origen (para simular que Firestore es un servidor real y no se entera de que el navegador recargó), se respalda en `localStorage` en vez de en un objeto `window` normal.
3. Se interceptan también las URLs de `fcfProxy` para devolver JSON de prueba controlado (partidos, temporadas...).
4. Se lanza Chromium con `executablePath: "/opt/pw-browsers/chromium"` (necesario en el entorno de desarrollo en la nube).
5. Aserciones por DOM/consola, y capturas de pantalla leídas de vuelta cuando lo que importa es la posición/aspecto visual, no solo el estado.
6. **Antes de entregar cualquier cambio**, se borran todos los artefactos de test (`node_modules`, `package.json`, archivos `fake-firebase-*.js`, scripts `test_*.js`, capturas) — el repo de producción nunca debe llevarlos.

Si vas a tocar algo de Firestore/Auth, replica este patrón antes de dar el cambio por bueno — no hay entorno de Firebase real accesible desde un sandbox de desarrollo típico (sin acceso a internet saliente hacia Firebase/fcf.cat), así que simular es la única forma de verificar sin desplegar a ciegas.

---

## 12. Deuda técnica y cosas a vigilar

- **Duplicación de código entre `app.js` y `admin.html`.** No hay módulos compartidos: `normalizeTeamName`, `fcfFetch` (con timeout), el editor de color HSV, etc. están copiados en los dos sitios. Si arreglas un bug en una copia, revisa si la otra lo tiene también.
- **El buscador automático de escudos está roto y apagado** (§7.6) — el código sigue ahí pero no lo reactives sin verificar de nuevo, con una respuesta HTML real, si fcf.cat sigue renderizando esa página en el cliente.
- **Seguridad de Firestore deliberadamente laxa** (§5.4) — cualquier sesión autenticada, incluida una anónima, puede leer/escribir el documento de *cualquier* usuario en `users/*`. Aceptable para el volumen y la naturaleza de los datos de hoy (nada financiero ni médico), pero no lo pierdas de vista si el proyecto crece.
- **No hay ningún cron/Cloud Function programada.** Cualquier tarea de "limpieza periódica" (como el borrado de mensajes leídos con más de un mes) se resuelve de forma oportunista, ejecutándose la próxima vez que alguien accede a los datos relevantes — no hay garantía de que se ejecute si nadie vuelve a mirar esa pantalla.
- **`partidos.value` incluye la temporada completa**, jornadas futuras incluidas (a 0-0, sin jugar) — cualquier código nuevo que itere partidos por jornada debe acordarse de filtrar por "jugado" explícitamente si lo que quiere es solo resultados reales (ver §7.3, bug ya corregido una vez).
- **El campo `escudo`/`ESCUDO_CASA`/`ESCUDO_FUERA` de la FCF puede venir "no vacío pero roto".** Cualquier lógica nueva que decida "si hay algo en este campo, no hace falta mirar el override" repetirá el bug de Cambrils/Prat — sigue siempre la regla de §7.4 (override primero, siempre).
