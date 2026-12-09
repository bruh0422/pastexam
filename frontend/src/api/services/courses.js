import { api } from './client'

export const courseService = {
  listCategories() {
    return api.get('/courses/categories')
  },

  listCourses() {
    return api.get('/courses')
  },

  getCourseArchives(courseId) {
    return api.get(`/courses/${courseId}/archives`)
  },

  listCourseMessages(courseId) {
    return api.get(`/courses/${courseId}/messages`)
  },

  createCourseMessage(courseId, payload) {
    return api.post(`/courses/${courseId}/messages`, payload)
  },

  updateCourseMessage(courseId, messageId, payload) {
    return api.patch(`/courses/${courseId}/messages/${messageId}`, payload)
  },

  deleteCourseMessage(courseId, messageId) {
    return api.delete(`/courses/${courseId}/messages/${messageId}`)
  },

  getAllCourses() {
    return api.get('/courses/admin/courses')
  },

  createCourse(courseData) {
    return api.post('/courses/admin/courses', courseData)
  },

  updateCourse(courseId, courseData) {
    return api.put(`/courses/admin/courses/${courseId}`, courseData)
  },

  deleteCourse(courseId) {
    return api.delete(`/courses/admin/courses/${courseId}`)
  },
}
