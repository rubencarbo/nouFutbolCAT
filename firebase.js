// Firebase config — listo para Auth / Firestore más adelante
var firebaseConfig = {
  apiKey: "TU_API_KEY",
  authDomain: "TU_PROJECT.firebaseapp.com",
  projectId: "TU_PROJECT_ID",
  storageBucket: "TU_PROJECT.appspot.com",
  messagingSenderId: "TU_SENDER_ID",
  appId: "TU_APP_ID"
};

function initFirebase() {
  console.info("[Firebase] Config lista. Añade credenciales cuando actives Auth/Firestore.");
  return { config: firebaseConfig };
}

window.firebaseConfig = firebaseConfig;
window.initFirebase = initFirebase;
