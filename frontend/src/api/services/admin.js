import { api } from './client'

export const getCategories = () => {
  return api.get('/courses/admin/categories')
}

export const createCategory = (categoryData) => {
  return api.post('/courses/admin/categories', categoryData)
}

export const updateCategory = (key, categoryData) => {
  return api.put(`/courses/admin/categories/${encodeURIComponent(key)}`, categoryData)
}

export const deleteCategory = (key) => {
  return api.delete(`/courses/admin/categories/${encodeURIComponent(key)}`)
}

export const reorderCategories = (keys) => {
  return api.put('/courses/admin/categories/reorder', { keys })
}

export const getCourses = () => {
  return api.get('/courses/admin/courses')
}

export const createCourse = (courseData) => {
  return api.post('/courses/admin/courses', courseData)
}

export const updateCourse = (courseId, courseData) => {
  return api.put(`/courses/admin/courses/${courseId}`, courseData)
}

export const deleteCourse = (courseId) => {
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
