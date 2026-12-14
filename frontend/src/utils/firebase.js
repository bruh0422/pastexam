const REDIRECT_PENDING_KEY = 'pastexam:firebase-redirect-pending'

let firebaseRuntimePromise = null
let cachedRuntime = null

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

function markPendingGoogleRedirect() {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.setItem(REDIRECT_PENDING_KEY, '1')
  } catch {
    // ignore storage errors in restricted contexts
  }
}

function clearPendingGoogleRedirect() {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.removeItem(REDIRECT_PENDING_KEY)
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function hasPendingGoogleRedirect() {
  if (typeof sessionStorage === 'undefined') return false
  try {
    return sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1'
  } catch {
    return false
  }
}

async function loadFirebaseRuntime() {
  if (cachedRuntime) {
    return cachedRuntime
  }

  if (!firebaseRuntimePromise) {
    firebaseRuntimePromise = (async () => {
      const config = getFirebaseConfig()
      if (!config.apiKey || !config.authDomain || !config.projectId) {
        throw new Error('Firebase 設定尚未完成，請檢查 VITE_FIREBASE_* 環境變數')
      }

      const [
        { initializeApp, getApps },
        {
          getAuth,
          GoogleAuthProvider,
          signInWithPopup,
          signInWithRedirect,
          getRedirectResult,
          signOut,
        },
      ] = await Promise.all([import('firebase/app'), import('firebase/auth')])

      const app = getApps().length ? getApps()[0] : initializeApp(config)
      const runtime = {
        auth: getAuth(app),
        GoogleAuthProvider,
        signInWithPopup,
        signInWithRedirect,
        getRedirectResult,
        signOut,
      }
      cachedRuntime = runtime
      return runtime
    })().catch((error) => {
      firebaseRuntimePromise = null
      throw error
    })
  }

  return firebaseRuntimePromise
}

export function preloadFirebaseAuth() {
  if (!isFirebaseConfigured()) return Promise.resolve(null)
  return loadFirebaseRuntime().catch(() => null)
}

function startPopupLogin(runtime) {
  const provider = new runtime.GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  return {
    provider,
    promise: runtime.signInWithPopup(runtime.auth, provider),
  }
}

function shouldFallbackToRedirect(error) {
  return (
    error?.code === 'auth/popup-blocked' ||
    error?.code === 'auth/operation-not-supported-in-this-environment'
  )
}

export async function signInWithGoogle() {
  const runtime = cachedRuntime
  let activeRuntime = runtime
  let popupAttempt

  if (runtime) {
    popupAttempt = startPopupLogin(runtime)
  } else {
    activeRuntime = await loadFirebaseRuntime()
    popupAttempt = startPopupLogin(activeRuntime)
  }

  try {
    const result = await popupAttempt.promise
    return result.user.getIdToken()
  } catch (error) {
    if (shouldFallbackToRedirect(error)) {
      markPendingGoogleRedirect()
      await activeRuntime.signInWithRedirect(activeRuntime.auth, popupAttempt.provider)
      return null
    }
    throw error
  }
}

export async function completeGoogleRedirectLogin() {
  if (!isFirebaseConfigured() || !hasPendingGoogleRedirect()) {
    return null
  }

  try {
    const runtime = await loadFirebaseRuntime()
    const result = await runtime.getRedirectResult(runtime.auth)
    return result?.user ? await result.user.getIdToken() : null
  } finally {
    clearPendingGoogleRedirect()
  }
}

export async function signOutFirebase() {
  if (!cachedRuntime && !firebaseRuntimePromise) return
  try {
    const runtime = cachedRuntime || (await firebaseRuntimePromise)
    await runtime.signOut(runtime.auth)
  } catch {
    // ignore best-effort sign-out failures
  }
}
