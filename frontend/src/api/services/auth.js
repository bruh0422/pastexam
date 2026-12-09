import { api } from './client'

export const authService = {
  async googleLogin(idToken) {
    const response = await api.post('/auth/google', { id_token: idToken })
    return response.data
  },

  async firebaseLogin(idToken) {
    const response = await api.post('/auth/firebase', { id_token: idToken })
    return response.data
  },

  async login(username, password) {
    const formData = new URLSearchParams()
    formData.append('username', username)
    formData.append('password', password)
    const response = await api.post('/auth/login', formData, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    })
    return response.data
  },

  logout() {
    return api.post('/auth/logout')
  },
}
