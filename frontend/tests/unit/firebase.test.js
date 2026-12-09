import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const initializeAppMock = vi.hoisted(() => vi.fn(() => ({ name: '[DEFAULT]' })))
const getAppsMock = vi.hoisted(() => vi.fn(() => []))
const getAuthMock = vi.hoisted(() => vi.fn(() => ({ currentUser: null })))
const signInWithPopupMock = vi.hoisted(() => vi.fn())
const signOutMock = vi.hoisted(() => vi.fn())
const setCustomParametersMock = vi.hoisted(() => vi.fn())

class GoogleAuthProviderMock {
  setCustomParameters = setCustomParametersMock
}

vi.mock('firebase/app', () => ({
  initializeApp: initializeAppMock,
  getApps: getAppsMock,
}))

vi.mock('firebase/auth', () => ({
  getAuth: getAuthMock,
  GoogleAuthProvider: GoogleAuthProviderMock,
  signInWithPopup: signInWithPopupMock,
  signOut: signOutMock,
}))

describe('firebase utils', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    getAppsMock.mockReturnValue([])
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('reports unconfigured when VITE_FIREBASE_API_KEY is missing', async () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', '')
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', '')
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '')

    const { isFirebaseConfigured, signInWithGoogle } = await import('@/utils/firebase')
    expect(isFirebaseConfigured()).toBe(false)
    await expect(signInWithGoogle()).rejects.toThrow('Firebase 設定尚未完成')
  })

  it('signs in with Google popup and returns ID token when configured', async () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-api-key')
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'test.firebaseapp.com')
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'test-project')

    const getIdTokenMock = vi.fn().mockResolvedValue('mock-id-token')
    signInWithPopupMock.mockResolvedValueOnce({
      user: { getIdToken: getIdTokenMock },
    })

    const { isFirebaseConfigured, signInWithGoogle } = await import('@/utils/firebase')
    expect(isFirebaseConfigured()).toBe(true)

    const token = await signInWithGoogle()
    expect(initializeAppMock).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: 'test-api-key',
        authDomain: 'test.firebaseapp.com',
        projectId: 'test-project',
      })
    )
    expect(setCustomParametersMock).toHaveBeenCalledWith({ prompt: 'select_account' })
    expect(signInWithPopupMock).toHaveBeenCalled()
    expect(token).toBe('mock-id-token')
  })

  it('signs out safely when no app is initialized', async () => {
    getAppsMock.mockReturnValue([])
    const { signOutFirebase } = await import('@/utils/firebase')
    await signOutFirebase()
    expect(signOutMock).not.toHaveBeenCalled()
  })
})
