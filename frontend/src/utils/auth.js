import {
  STORAGE_KEYS,
  getLocalItem,
  setLocalItem,
  removeLocalItem,
  getSessionItem,
  removeSessionItem,
} from './storage'

const LOCAL_TOKEN_KEY = STORAGE_KEYS.local.AUTH_TOKEN
const SESSION_TOKEN_KEY = STORAGE_KEYS.session.AUTH_TOKEN

export function decodeToken(token) {
  if (!token) return null

  try {
    const base64Url = token.split('.')[1]
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/')
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    )

    return JSON.parse(jsonPayload)
  } catch (error) {
    console.error('Error decoding token:', error)
    return null
  }
}

export function getCurrentUser() {
  const token = getToken()
  if (!token) return null

  const decoded = decodeToken(token)
  if (!decoded) return null

  return {
    id: decoded.uid,
    email: decoded.email,
    name: decoded.name,
    is_admin: decoded.is_admin || false,
    avatar: decoded.avatar_url,
    roles: decoded.realm_roles || {},
  }
}

export function isAuthenticated() {
  const token = getToken()
  if (!token) return false

  const decoded = decodeToken(token)
  if (!decoded) return false

  const currentTime = Math.floor(Date.now() / 1000)
  const bufferTime = 60

  return decoded.exp > currentTime - bufferTime
}

export function setToken(token) {
  setLocalItem(LOCAL_TOKEN_KEY, token)
  removeSessionItem(SESSION_TOKEN_KEY)
}

export function getToken() {
  const localToken = getLocalItem(LOCAL_TOKEN_KEY)
  if (localToken) return localToken

  const sessionToken = getSessionItem(SESSION_TOKEN_KEY)
  if (sessionToken) {
    setLocalItem(LOCAL_TOKEN_KEY, sessionToken)
    removeSessionItem(SESSION_TOKEN_KEY)
    return sessionToken
  }

  return null
}

export function removeToken() {
  removeLocalItem(LOCAL_TOKEN_KEY)
  removeSessionItem(SESSION_TOKEN_KEY)
}
