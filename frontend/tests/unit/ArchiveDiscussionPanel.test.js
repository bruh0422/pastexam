import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const listMessagesMock = vi.hoisted(() => vi.fn())
const sendMessageMock = vi.hoisted(() => vi.fn())

vi.mock('@/api', () => ({
  discussionService: {
    listArchiveMessages: listMessagesMock,
    sendArchiveMessage: sendMessageMock,
    deleteArchiveMessage: vi.fn(),
  },
  userService: {
    getMe: vi.fn(() => Promise.resolve({ data: { id: 1, nickname: '', name: 'me' } })),
    updateMyNickname: vi.fn(),
  },
}))

vi.mock('@/utils/auth', () => ({
  getCurrentUser: () => ({ id: 1, is_admin: false }),
}))

vi.mock('@/utils/analytics', () => ({
  trackEvent: vi.fn(),
  EVENTS: { DISCUSSION_SEND_MESSAGE: 'discussion-send-message' },
}))

import ArchiveDiscussionPanel from '@/components/ArchiveDiscussionPanel.vue'

const ButtonStub = {
  props: ['label', 'disabled'],
  emits: ['click'],
  template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
}

const TextareaStub = {
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template:
    '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
}

const mountPanel = () =>
  mount(ArchiveDiscussionPanel, {
    props: { courseId: 1, archiveId: 2, enabled: true },
    global: {
      provide: { toast: { add: vi.fn() } },
      stubs: {
        Button: ButtonStub,
        Textarea: TextareaStub,
        Dialog: true,
        ProgressSpinner: true,
        InputText: true,
        Checkbox: true,
      },
    },
  })

const message = (id, userId = 2, content = `msg ${id}`) => ({
  id,
  archive_id: 2,
  user_id: userId,
  user_name: `user ${userId}`,
  content,
  created_at: '2026-11-13T00:00:00Z',
})

describe('ArchiveDiscussionPanel', () => {
  beforeEach(() => {
    listMessagesMock.mockReset()
    sendMessageMock.mockReset()
    vi.useRealTimers()
  })

  it('shows a reconnect prompt instead of the empty state when initial load fails', async () => {
    listMessagesMock.mockRejectedValueOnce(new Error('network'))
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('無法連線到討論區')
    expect(wrapper.text()).not.toContain('還沒有人發起討論')

    listMessagesMock.mockResolvedValueOnce({ data: [] })
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('重新連線'))
      .trigger('click')
    await flushPromises()

    expect(listMessagesMock).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('還沒有人發起討論')
  })

  it('shows the empty state once history is loaded', async () => {
    listMessagesMock.mockResolvedValueOnce({ data: [] })
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('還沒有人發起討論')
  })

  it('restores the draft when sending fails', async () => {
    listMessagesMock.mockResolvedValueOnce({ data: [] })
    sendMessageMock.mockRejectedValueOnce({
      response: { data: { detail: 'too fast' } },
    })

    const wrapper = mountPanel()
    await flushPromises()

    const textarea = wrapper.find('textarea')
    await textarea.setValue('my long answer')
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('送出'))
      .trigger('click')
    await flushPromises()

    expect(sendMessageMock).toHaveBeenCalledWith(1, 2, 'my long answer')
    expect(textarea.element.value).toBe('my long answer')
  })

  it('deduplicates and orders messages by id', async () => {
    listMessagesMock.mockResolvedValueOnce({ data: [message(3), message(1), message(3)] })
    sendMessageMock.mockResolvedValueOnce({ data: message(2, 1, 'msg 2') })

    const wrapper = mountPanel()
    await flushPromises()

    const textarea = wrapper.find('textarea')
    await textarea.setValue('msg 2')
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('送出'))
      .trigger('click')
    await flushPromises()

    const texts = wrapper.text()
    expect(texts.match(/msg 3/g)).toHaveLength(1)
    expect(texts.indexOf('msg 1')).toBeLessThan(texts.indexOf('msg 2'))
    expect(texts.indexOf('msg 2')).toBeLessThan(texts.indexOf('msg 3'))
  })
})
