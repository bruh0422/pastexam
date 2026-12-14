import { api } from './client'
import { cachedRequest, invalidateCache } from '../requestCache'

const COURSES_LIST_KEY = 'courses:list'
const COURSE_ARCHIVES_PREFIX = 'courses:archives:'

export const courseService = {
  listCategories() {
    return api.get('/courses/categories')
  },

  listCourses() {
    return cachedRequest(COURSES_LIST_KEY, () => api.get('/courses'), 30_000)
  },

  getCourseArchives(courseId) {
    return cachedRequest(
      `${COURSE_ARCHIVES_PREFIX}${courseId}`,
      () => api.get(`/courses/${courseId}/archives`),
      15_000
    )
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
    invalidateCache(COURSES_LIST_KEY)
    return api.post('/courses/admin/courses', courseData)
  },

  updateCourse(courseId, courseData) {
    invalidateCache(COURSES_LIST_KEY)
    return api.put(`/courses/admin/courses/${courseId}`, courseData)
  },

  deleteCourse(courseId) {
    invalidateCache(COURSES_LIST_KEY)
    invalidateCache(`${COURSE_ARCHIVES_PREFIX}${courseId}`)
    return api.delete(`/courses/admin/courses/${courseId}`)
  },
}
