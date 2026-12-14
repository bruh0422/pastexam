import { api } from './client'
import { invalidateCache, invalidateCachePrefix } from '../requestCache'

export const archiveService = {
  listTypes() {
    return api.get('/archives/types')
  },

  uploadArchive(formData) {
    invalidateCache('courses:list')
    invalidateCachePrefix('courses:archives:')
    return api.post('/archives/upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    })
  },

  getArchivePreviewUrl(courseId, archiveId) {
    return api.get(`/courses/${courseId}/archives/${archiveId}/preview`)
  },

  getArchiveDownloadUrl(courseId, archiveId) {
    invalidateCache(`courses:archives:${courseId}`)
    return api.get(`/courses/${courseId}/archives/${archiveId}/download`)
  },

  deleteArchive(courseId, archiveId) {
    invalidateCache(`courses:archives:${courseId}`)
    return api.delete(`/courses/${courseId}/archives/${archiveId}`)
  },

  updateArchive(courseId, archiveId, data) {
    invalidateCache(`courses:archives:${courseId}`)
    const formData = new FormData()
    Object.entries(data).forEach(([key, value]) => {
      formData.append(key, value)
    })
    return api.patch(`/courses/${courseId}/archives/${archiveId}`, formData)
  },

  updateArchiveCourse(courseId, archiveId, newCourseId) {
    invalidateCache('courses:list')
    invalidateCache(`courses:archives:${courseId}`)
    invalidateCache(`courses:archives:${newCourseId}`)
    return api.patch(`/courses/${courseId}/archives/${archiveId}/course`, {
      course_id: newCourseId,
    })
  },

  updateArchiveCourseByCategoryAndName(courseId, archiveId, courseName, courseCategory) {
    invalidateCache('courses:list')
    invalidateCachePrefix('courses:archives:')
    return api.patch(`/courses/${courseId}/archives/${archiveId}/course`, {
      course_name: courseName,
      course_category: courseCategory,
    })
  },
}
