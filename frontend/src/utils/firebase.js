let firebaseModulesPromise = null

function loadFirebaseModules() {
  if (!firebaseModulesPromise) {
    firebaseModulesPromise = Promise.all([import('firebase/app'), import('firebase/auth')])
  }
  return firebaseModulesPromise
}

function getFirebaseConfig() {
  return {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim(),
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim(),
    appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim(),
  }
}

export function isFirebaseConfigured() {
  const config = getFirebaseConfig()
  return Boolean(config.apiKey && config.authDomain && config.projectId)
}

async function getFirebaseAuthInstance() {
  const config = getFirebaseConfig()
  if (!config.apiKey || !config.authDomain || !config.projectId) {
    throw new Error('Firebase 設定尚未完成，請檢查 VITE_FIREBASE_* 環境變數')
  }

  const [{ initializeApp, getApps }, { getAuth }] = await loadFirebaseModules()
  const app = getApps().length ? getApps()[0] : initializeApp(config)
  return getAuth(app)
}

export async function signInWithGoogle() {
  const auth = await getFirebaseAuthInstance()
  const [, { GoogleAuthProvider, signInWithPopup }] = await loadFirebaseModules()
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  const result = await signInWithPopup(auth, provider)
  return result.user.getIdToken()
}

export async function signOutFirebase() {
  if (!firebaseModulesPromise) return
  try {
    const [{ getApps }, { getAuth, signOut }] = await loadFirebaseModules()
    if (!getApps().length) return
    const auth = getAuth(getApps()[0])
    await signOut(auth)
  } catch {
    // ignore best-effort sign-out failures
  }
}
