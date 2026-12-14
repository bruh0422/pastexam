import { api } from './client'
import { clearRequestCache } from '../requestCache'

export const authService = {
  async googleLogin(idToken) {
    clearRequestCache()
    const response = await api.post('/auth/google', { id_token: idToken })
    return response.data
  },

  async firebaseLogin(idToken) {
    clearRequestCache()
    const response = await api.post('/auth/firebase', { id_token: idToken })
    return response.data
  },

  async login(username, password) {
    clearRequestCache()
    const formData = new URLSearchParams()
    formData.append('username', username)
    formData.append('password', password)
    const response = await api.post('/auth/login', formData, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    })
    return response.data
  },

  logout() {
    clearRequestCache()
    return api.post('/auth/logout')
  },
}
