import { describe, it, expect, vi, beforeEach } from 'vitest'
import { courseService } from '@/api/services/courses.js'
import { archiveService } from '@/api/services/archives.js'
import { notificationService } from '@/api/services/notifications.js'
import { authService } from '@/api/services/auth.js'
import { memeService } from '@/api/services/meme.js'
import { statisticsService } from '@/api/services/statistics.js'
import { discussionService } from '@/api/services/discussion.js'
import { userService } from '@/api/services/users.js'
import { aiExamService } from '@/api/services/aiExam.js'
import * as adminService from '@/api/services/admin.js'

const getMock = vi.hoisted(() => vi.fn())
const postMock = vi.hoisted(() => vi.fn())
const deleteMock = vi.hoisted(() => vi.fn())
const patchMock = vi.hoisted(() => vi.fn())
const putMock = vi.hoisted(() => vi.fn())
const interceptors = vi.hoisted(() => ({
  request: { use: vi.fn() },
  response: { use: vi.fn() },
}))

vi.mock('@/api/services/client', () => ({
  api: {
    get: getMock,
    post: postMock,
    delete: deleteMock,
    patch: patchMock,
    put: putMock,
    interceptors,
  },
  bindUnauthorizedWebSocket: (ws) => ws,
  buildWebSocketUrl: (path) => `ws://localhost${path}`,
}))

describe('API service wrappers', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
    deleteMock.mockReset()
    patchMock.mockReset()
    putMock.mockReset()
  })

  it('courseService proxies to API client', () => {
    courseService.listCategories()
    expect(getMock).toHaveBeenCalledWith('/courses/categories')

    courseService.listCourses()
    expect(getMock).toHaveBeenCalledWith('/courses')

    courseService.getCourseArchives('course-1')
    expect(getMock).toHaveBeenCalledWith('/courses/course-1/archives')

    courseService.listCourseMessages('course-1')
    expect(getMock).toHaveBeenCalledWith('/courses/course-1/messages')

    courseService.createCourseMessage('course-1', { title: '筆記', content: '重點' })
    expect(postMock).toHaveBeenCalledWith('/courses/course-1/messages', {
      title: '筆記',
      content: '重點',
    })

    courseService.updateCourseMessage('course-1', 5, { is_pinned: true })
    expect(patchMock).toHaveBeenCalledWith('/courses/course-1/messages/5', { is_pinned: true })

    courseService.deleteCourseMessage('course-1', 5)
    expect(deleteMock).toHaveBeenCalledWith('/courses/course-1/messages/5')

    courseService.getAllCourses()
    expect(getMock).toHaveBeenCalledWith('/courses/admin/courses')

    courseService.createCourse({ name: 'Algorithms' })
    expect(postMock).toHaveBeenCalledWith('/courses/admin/courses', { name: 'Algorithms' })

    courseService.updateCourse('course-1', { name: 'Updated' })
    expect(putMock).toHaveBeenCalledWith('/courses/admin/courses/course-1', { name: 'Updated' })

    courseService.deleteCourse('course-1')
    expect(deleteMock).toHaveBeenCalledWith('/courses/admin/courses/course-1')
  })

  it('archiveService proxies to API client', () => {
    archiveService.listTypes()
    expect(getMock).toHaveBeenCalledWith('/archives/types')

    const formData = new FormData()
    archiveService.uploadArchive(formData)
    expect(postMock).toHaveBeenCalledWith(
      '/archives/upload',
      formData,
      expect.objectContaining({
        headers: { 'Content-Type': 'multipart/form-data' },
      })
    )

    archiveService.getArchivePreviewUrl('course-1', 'arch-1')
    expect(getMock).toHaveBeenCalledWith('/courses/course-1/archives/arch-1/preview')

    archiveService.getArchiveDownloadUrl('course-1', 'arch-1')
    expect(getMock).toHaveBeenCalledWith('/courses/course-1/archives/arch-1/download')

    archiveService.deleteArchive('course-1', 'arch-1')
    expect(deleteMock).toHaveBeenCalledWith('/courses/course-1/archives/arch-1')

    archiveService.updateArchive('course-1', 'arch-1', { name: 'Exam' })
    expect(patchMock).toHaveBeenCalledWith(
      '/courses/course-1/archives/arch-1',
      expect.any(FormData)
    )

    archiveService.updateArchiveCourse('course-1', 'arch-1', 'course-2')
    expect(patchMock).toHaveBeenCalledWith('/courses/course-1/archives/arch-1/course', {
      course_id: 'course-2',
    })

    archiveService.updateArchiveCourseByCategoryAndName('course-1', 'arch-1', 'Linear', 'freshman')
    expect(patchMock).toHaveBeenCalledWith('/courses/course-1/archives/arch-1/course', {
      course_name: 'Linear',
      course_category: 'freshman',
    })
  })

  it('notification service proxies', () => {
    notificationService.getActive()
    expect(getMock).toHaveBeenCalledWith('/notifications/active')

    notificationService.getAll()
    expect(getMock).toHaveBeenCalledWith('/notifications')

    notificationService.getAllAdmin()
    expect(getMock).toHaveBeenCalledWith('/notifications/admin/notifications')

    notificationService.create({ title: 'New' })
    expect(postMock).toHaveBeenCalledWith('/notifications/admin/notifications', { title: 'New' })

    notificationService.update(1, { title: 'Updated' })
    expect(putMock).toHaveBeenCalledWith('/notifications/admin/notifications/1', {
      title: 'Updated',
    })

    notificationService.remove(1)
    expect(deleteMock).toHaveBeenCalledWith('/notifications/admin/notifications/1')
  })

  it('auth service proxies', async () => {
    postMock.mockResolvedValueOnce({ data: { access_token: 'google-abc' } })
    const googleData = await authService.googleLogin('id-token-123')
    expect(postMock).toHaveBeenCalledWith('/auth/google', { id_token: 'id-token-123' })
    expect(googleData).toEqual({ access_token: 'google-abc' })

    postMock.mockResolvedValueOnce({ data: { access_token: 'abc' } })
    const data = await authService.firebaseLogin('id-token-123')
    expect(postMock).toHaveBeenCalledWith('/auth/firebase', { id_token: 'id-token-123' })
    expect(data).toEqual({ access_token: 'abc' })

    postMock.mockResolvedValueOnce({ data: { access_token: 'local-abc' } })
    const localData = await authService.login('admin', 'secret123')
    expect(postMock).toHaveBeenCalledWith(
      '/auth/login',
      expect.any(URLSearchParams),
      expect.objectContaining({
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      })
    )
    const sentParams = postMock.mock.calls[2][1]
    expect(sentParams.get('username')).toBe('admin')
    expect(sentParams.get('password')).toBe('secret123')
    expect(localData).toEqual({ access_token: 'local-abc' })

    authService.logout()
    expect(postMock).toHaveBeenCalledWith('/auth/logout')
  })

  it('meme service proxies', () => {
    memeService.getRandomMeme()
    expect(getMock).toHaveBeenCalledWith('/meme')
  })

  it('statistics service handles success and error', async () => {
    const response = { data: { count: 1 } }
    getMock.mockResolvedValueOnce(response)
    await expect(statisticsService.getSystemStatistics()).resolves.toBe(response)

    const error = new Error('fail')
    getMock.mockRejectedValueOnce(error)
    await expect(statisticsService.getSystemStatistics()).rejects.toThrow('fail')
  })

  it('discussion service proxies', () => {
    discussionService.listArchiveMessages('course-1', 'arch-1')
    expect(getMock).toHaveBeenCalledWith('/courses/course-1/archives/arch-1/discussion/messages', {
      params: { limit: 50, before_id: undefined },
    })

    discussionService.sendArchiveMessage('course-1', 'arch-1', 'hello')
    expect(postMock).toHaveBeenCalledWith('/courses/course-1/archives/arch-1/discussion/messages', {
      content: 'hello',
    })

    discussionService.deleteArchiveMessage('course-1', 'arch-1', 123)
    expect(deleteMock).toHaveBeenCalledWith('/courses/course-1/archives/arch-1/discussion/123')
  })

  it('user service proxies', () => {
    userService.getMe()
    expect(getMock).toHaveBeenCalledWith('/users/me')

    userService.updateMyNickname('Nick')
    expect(patchMock).toHaveBeenCalledWith('/users/me/nickname', { nickname: 'Nick' })
  })

  it('aiExam service proxies', () => {
    aiExamService.getModels()
    expect(getMock).toHaveBeenCalledWith('/ai-exam/models')

    aiExamService.generateMockExam({ archive_ids: [1, 2], model: 'gemini-2.5-pro' })
    expect(postMock).toHaveBeenCalledWith('/ai-exam/generate', {
      archive_ids: [1, 2],
      model: 'gemini-2.5-pro',
      prompt: null,
      temperature: null,
    })

    aiExamService.getTaskStatus('task-1')
    expect(getMock).toHaveBeenCalledWith('/ai-exam/task/task-1')

    aiExamService.deleteTask('task-1')
    expect(deleteMock).toHaveBeenCalledWith('/ai-exam/task/task-1')

    aiExamService.getApiKeyStatus()
    expect(getMock).toHaveBeenCalledWith('/ai-exam/api-key')

    aiExamService.updateApiKey('key-123')
    expect(putMock).toHaveBeenCalledWith('/ai-exam/api-key', { gemini_api_key: 'key-123' })
  })

  it('admin service exports call API client', () => {
    adminService.getCourses()
    expect(getMock).toHaveBeenCalledWith('/courses/admin/courses')

    adminService.createCourse({ name: 'New' })
    expect(postMock).toHaveBeenCalledWith('/courses/admin/courses', { name: 'New' })

    adminService.updateCourse(1, { name: 'Updated' })
    expect(putMock).toHaveBeenCalledWith('/courses/admin/courses/1', { name: 'Updated' })

    adminService.deleteCourse(1)
    expect(deleteMock).toHaveBeenCalledWith('/courses/admin/courses/1')

    adminService.getUsers({ page: 2, page_size: 10 })
    expect(getMock).toHaveBeenCalledWith('/users/admin/users', {
      params: { page: 2, page_size: 10 },
    })

    adminService.createUser({ name: 'Alice' })
    expect(postMock).toHaveBeenCalledWith('/users/admin/users', { name: 'Alice' })

    adminService.updateUser(2, { name: 'Bob' })
    expect(putMock).toHaveBeenCalledWith('/users/admin/users/2', { name: 'Bob' })

    adminService.deleteUser(2)
    expect(deleteMock).toHaveBeenCalledWith('/users/admin/users/2')

    adminService.getCategories()
    expect(getMock).toHaveBeenCalledWith('/courses/admin/categories')

    adminService.createCategory({ key: 'slides', name: 'Slides' })
    expect(postMock).toHaveBeenCalledWith('/courses/admin/categories', {
      key: 'slides',
      name: 'Slides',
    })

    adminService.updateCategory('slides', { name: 'Course Slides' })
    expect(putMock).toHaveBeenCalledWith('/courses/admin/categories/slides', {
      name: 'Course Slides',
    })

    adminService.deleteCategory('slides')
    expect(deleteMock).toHaveBeenCalledWith('/courses/admin/categories/slides')

    adminService.reorderCategories(['general', 'freshman'])
    expect(putMock).toHaveBeenCalledWith('/courses/admin/categories/reorder', {
      keys: ['general', 'freshman'],
    })

    adminService.getArchiveTypes()
    expect(getMock).toHaveBeenCalledWith('/archives/admin/types')

    adminService.createArchiveType({ key: 'lab', name: '實驗' })
    expect(postMock).toHaveBeenCalledWith('/archives/admin/types', {
      key: 'lab',
      name: '實驗',
    })

    adminService.updateArchiveType('lab', { name: '上機考' })
    expect(putMock).toHaveBeenCalledWith('/archives/admin/types/lab', {
      name: '上機考',
    })

    adminService.deleteArchiveType('lab')
    expect(deleteMock).toHaveBeenCalledWith('/archives/admin/types/lab')

    adminService.reorderArchiveTypes(['homework', 'midterm'])
    expect(putMock).toHaveBeenCalledWith('/archives/admin/types/reorder', {
      keys: ['homework', 'midterm'],
    })
  })
})
