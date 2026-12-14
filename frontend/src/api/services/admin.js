import { api } from './client'
import { invalidateCache } from '../requestCache'

export const getCategories = () => {
  return api.get('/courses/admin/categories')
}

export const createCategory = (categoryData) => {
  invalidateCache('courses:list')
  return api.post('/courses/admin/categories', categoryData)
}

export const updateCategory = (key, categoryData) => {
  invalidateCache('courses:list')
  return api.put(`/courses/admin/categories/${encodeURIComponent(key)}`, categoryData)
}

export const deleteCategory = (key) => {
  invalidateCache('courses:list')
  return api.delete(`/courses/admin/categories/${encodeURIComponent(key)}`)
}

export const reorderCategories = (keys) => {
  invalidateCache('courses:list')
  return api.put('/courses/admin/categories/reorder', { keys })
}

export const getArchiveTypes = () => {
  return api.get('/archives/admin/types')
}

export const createArchiveType = (typeData) => {
  return api.post('/archives/admin/types', typeData)
}

export const updateArchiveType = (key, typeData) => {
  return api.put(`/archives/admin/types/${encodeURIComponent(key)}`, typeData)
}

export const deleteArchiveType = (key) => {
  return api.delete(`/archives/admin/types/${encodeURIComponent(key)}`)
}

export const reorderArchiveTypes = (keys) => {
  return api.put('/archives/admin/types/reorder', { keys })
}

export const getCourses = () => {
  return api.get('/courses/admin/courses')
}

export const createCourse = (courseData) => {
  invalidateCache('courses:list')
  return api.post('/courses/admin/courses', courseData)
}

export const updateCourse = (courseId, courseData) => {
  invalidateCache('courses:list')
  return api.put(`/courses/admin/courses/${courseId}`, courseData)
}

export const deleteCourse = (courseId) => {
  invalidateCache('courses:list')
  invalidateCache(`courses:archives:${courseId}`)
  return api.delete(`/courses/admin/courses/${courseId}`)
}
export const getUsers = (params) => {
  return api.get('/users/admin/users', { params })
}

export const createUser = (userData) => {
  return api.post('/users/admin/users', userData)
}

export const updateUser = (userId, userData) => {
  return api.put(`/users/admin/users/${userId}`, userData)
}

export const deleteUser = (userId) => {
  return api.delete(`/users/admin/users/${userId}`)
}

export const restoreUser = (userId) => {
  return api.post(`/users/admin/users/${userId}/restore`)
}

export const getRateLimits = () => {
  return api.get('/admin/rate-limits')
}

export const updateRateLimit = (key, data) => {
  return api.put(`/admin/rate-limits/${encodeURIComponent(key)}`, data)
}

export const resetRateLimits = () => {
  return api.post('/admin/rate-limits/reset')
}
