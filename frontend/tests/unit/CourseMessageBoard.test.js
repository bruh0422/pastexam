import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import CourseMessageBoard from '@/components/CourseMessageBoard.vue'

const listCourseMessagesMock = vi.hoisted(() => vi.fn())
const createCourseMessageMock = vi.hoisted(() => vi.fn())
const updateCourseMessageMock = vi.hoisted(() => vi.fn())
const deleteCourseMessageMock = vi.hoisted(() => vi.fn())
const isUnauthorizedErrorMock = vi.hoisted(() => vi.fn(() => false))

const toastAddMock = vi.hoisted(() => vi.fn())
const confirmRequireMock = vi.hoisted(() => vi.fn((opts) => opts.accept && opts.accept()))

vi.mock('@/api', () => ({
  courseService: {
    listCourseMessages: listCourseMessagesMock,
    createCourseMessage: createCourseMessageMock,
    updateCourseMessage: updateCourseMessageMock,
    deleteCourseMessage: deleteCourseMessageMock,
  },
}))

vi.mock('@/utils/http', () => ({
  isUnauthorizedError: isUnauthorizedErrorMock,
}))

const stubs = {
  Button: { template: '<button><slot /></button>' },
  Tag: { template: '<span><slot /></span>' },
  Dialog: { template: '<div><slot /><slot name="footer" /></div>' },
  InputText: { template: '<input />' },
  Textarea: { template: '<textarea />' },
  ProgressSpinner: { template: '<div></div>' },
}

function mountBoard(props = {}) {
  return mount(CourseMessageBoard, {
    props: {
      courseId: 10,
      courseName: '資料結構',
      isAdmin: true,
      ...props,
    },
    global: {
      stubs,
      provide: {
        toast: { add: toastAddMock },
        confirm: { require: confirmRequireMock },
      },
    },
  })
}

describe('CourseMessageBoard', () => {
  beforeEach(() => {
    toastAddMock.mockReset()
    confirmRequireMock.mockClear()
    isUnauthorizedErrorMock.mockReturnValue(false)
    listCourseMessagesMock.mockResolvedValue({
      data: [
        {
          id: 2,
          course_id: 10,
          title: '修課心得',
          content: 'a'.repeat(400),
          is_pinned: false,
          user_name: 'Alice',
          is_mine: true,
          created_at: '2026-12-09T09:00:00Z',
          updated_at: '2026-12-09T09:00:00Z',
        },
      ],
    })
    createCourseMessageMock.mockResolvedValue({
      data: {
        id: 3,
        course_id: 10,
        title: '筆記',
        content: '考試可帶一張 A4 大抄',
        is_pinned: false,
        user_name: 'Bob',
        is_mine: true,
        created_at: '2026-12-09T09:05:00Z',
        updated_at: '2026-12-09T09:05:00Z',
      },
    })
    updateCourseMessageMock.mockImplementation(async (_courseId, id, payload) => ({
      data: {
        id,
        course_id: 10,
        title: payload.title ?? '修課心得',
        content: payload.content ?? '更新後內容',
        is_pinned: payload.is_pinned ?? false,
        user_name: 'Alice',
        is_mine: true,
        created_at: '2026-12-09T09:00:00Z',
        updated_at: '2026-12-09T09:10:00Z',
      },
    }))
    deleteCourseMessageMock.mockResolvedValue({ data: { success: true } })
  })

  it('loads messages, imports .txt note, creates, pins, edits, and deletes messages', async () => {
    const wrapper = mountBoard()
    await flushPromises()

    expect(listCourseMessagesMock).toHaveBeenCalledWith(10)
    expect(wrapper.emitted('count-change')?.at(-1)).toEqual([1])

    // Long message truncation & toggle
    const msg = wrapper.vm.messages[0]
    expect(wrapper.text()).toContain('...')
    wrapper.vm.toggleExpanded(msg.id)
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('a'.repeat(400))

    // Import .txt file fills title (without .txt) and content
    wrapper.vm.openCreateDialog()
    await wrapper.vm.handleTxtFileSelect({
      target: {
        value: 'note.txt',
        files: [
          {
            name: '期中重點.txt',
            text: () => Promise.resolve('1. 時間複雜度\r\n2. 遞迴樹'),
          },
        ],
      },
    })
    expect(wrapper.vm.form.title).toBe('期中重點')
    expect(wrapper.vm.form.content).toBe('1. 時間複雜度\n2. 遞迴樹')

    // Save new message
    wrapper.vm.form.title = '筆記'
    wrapper.vm.form.content = '考試可帶一張 A4 大抄'
    await wrapper.vm.saveMessage()
    expect(createCourseMessageMock).toHaveBeenCalledWith(10, {
      title: '筆記',
      content: '考試可帶一張 A4 大抄',
    })
    expect(wrapper.vm.messages).toHaveLength(2)

    // Pin message moves it first
    await wrapper.vm.togglePin(wrapper.vm.messages[1])
    expect(updateCourseMessageMock).toHaveBeenCalledWith(10, msg.id, { is_pinned: true })
    expect(wrapper.vm.messages[0].id).toBe(msg.id)

    // Edit message
    wrapper.vm.openEditDialog(wrapper.vm.messages[0])
    wrapper.vm.form.content = '修改後重點'
    await wrapper.vm.saveMessage()
    expect(updateCourseMessageMock).toHaveBeenCalledWith(10, msg.id, {
      title: '修課心得',
      content: '修改後重點',
    })

    // Delete message
    await wrapper.vm.confirmDelete(wrapper.vm.messages[0])
    expect(deleteCourseMessageMock).toHaveBeenCalledWith(10, msg.id)
    expect(wrapper.vm.messages).toHaveLength(1)

    wrapper.unmount()
  })

  it('handles load failure gracefully', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    listCourseMessagesMock.mockRejectedValueOnce(new Error('network'))
    const wrapper = mountBoard()
    await flushPromises()

    expect(wrapper.vm.loadError).toBe(true)
    expect(wrapper.emitted('count-change')?.at(-1)).toEqual([0])

    errSpy.mockRestore()
    wrapper.unmount()
  })
})
