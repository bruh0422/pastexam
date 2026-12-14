import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const initializeAppMock = vi.hoisted(() => vi.fn(() => ({ name: '[DEFAULT]' })))
const getAppsMock = vi.hoisted(() => vi.fn(() => []))
const getAuthMock = vi.hoisted(() => vi.fn(() => ({ app: 'auth-instance' })))
const setCustomParametersMock = vi.hoisted(() => vi.fn())
const GoogleAuthProviderMock = vi.hoisted(() =>
  vi.fn(function MockGoogleAuthProvider() {
    this.setCustomParameters = setCustomParametersMock
  })
)
const signInWithPopupMock = vi.hoisted(() => vi.fn())
const signInWithRedirectMock = vi.hoisted(() => vi.fn())
const getRedirectResultMock = vi.hoisted(() => vi.fn())
const signOutMock = vi.hoisted(() => vi.fn())

vi.mock('firebase/app', () => ({
  initializeApp: initializeAppMock,
  getApps: getAppsMock,
}))

vi.mock('firebase/auth', () => ({
  getAuth: getAuthMock,
  GoogleAuthProvider: GoogleAuthProviderMock,
  signInWithPopup: signInWithPopupMock,
  signInWithRedirect: signInWithRedirectMock,
  getRedirectResult: getRedirectResultMock,
  signOut: signOutMock,
}))

describe('firebase auth helpers', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.unstubAllEnvs()
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-api-key')
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'test.firebaseapp.com')
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'test-project')
    vi.stubEnv('VITE_FIREBASE_APP_ID', 'test-app-id')

    initializeAppMock.mockClear()
    getAppsMock.mockReset().mockReturnValue([])
    getAuthMock.mockClear()
    setCustomParametersMock.mockClear()
    GoogleAuthProviderMock.mockClear()
    signInWithPopupMock.mockReset()
    signInWithRedirectMock.mockReset()
    getRedirectResultMock.mockReset()
    signOutMock.mockReset()
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('calls signInWithPopup synchronously when preloaded', async () => {
    const { preloadFirebaseAuth, signInWithGoogle } = await import('@/utils/firebase')

    await preloadFirebaseAuth()

    let resolvePopup
    signInWithPopupMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePopup = resolve
        })
    )

    const loginPromise = signInWithGoogle()
    expect(signInWithPopupMock).toHaveBeenCalledTimes(1)

    resolvePopup({ user: { getIdToken: vi.fn().mockResolvedValue('popup-id-token') } })
    await expect(loginPromise).resolves.toBe('popup-id-token')
  })

  it.each(['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'])(
    'falls back to signInWithRedirect on %s and marks pending flag',
    async (errorCode) => {
      const { preloadFirebaseAuth, signInWithGoogle, hasPendingGoogleRedirect } =
        await import('@/utils/firebase')

      await preloadFirebaseAuth()
      signInWithPopupMock.mockRejectedValueOnce({ code: errorCode })
      signInWithRedirectMock.mockResolvedValueOnce(undefined)

      const result = await signInWithGoogle()
      expect(result).toBeNull()
      expect(signInWithRedirectMock).toHaveBeenCalledTimes(1)
      expect(hasPendingGoogleRedirect()).toBe(true)
    }
  )

  it('rethrows user popup cancellation without falling back to redirect', async () => {
    const { preloadFirebaseAuth, signInWithGoogle, hasPendingGoogleRedirect } =
      await import('@/utils/firebase')

    await preloadFirebaseAuth()
    signInWithPopupMock.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' })

    await expect(signInWithGoogle()).rejects.toEqual({ code: 'auth/popup-closed-by-user' })
    expect(signInWithRedirectMock).not.toHaveBeenCalled()
    expect(hasPendingGoogleRedirect()).toBe(false)
  })

  it('completes redirect login and clears pending flag', async () => {
    const { completeGoogleRedirectLogin, hasPendingGoogleRedirect } =
      await import('@/utils/firebase')

    expect(await completeGoogleRedirectLogin()).toBeNull()
    expect(getRedirectResultMock).not.toHaveBeenCalled()

    sessionStorage.setItem('pastexam:firebase-redirect-pending', '1')
    getRedirectResultMock.mockResolvedValueOnce({
      user: { getIdToken: vi.fn().mockResolvedValue('redirect-id-token') },
    })

    const token = await completeGoogleRedirectLogin()
    expect(token).toBe('redirect-id-token')
    expect(getRedirectResultMock).toHaveBeenCalledTimes(1)
    expect(hasPendingGoogleRedirect()).toBe(false)
  })
})
