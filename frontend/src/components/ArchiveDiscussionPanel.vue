<template>
  <div class="discussion-panel flex flex-column" :style="{ width }">
    <div
      v-if="showHeader"
      class="discussion-header p-3 flex align-items-center justify-content-between"
    >
      <div class="font-semibold">討論區</div>
      <Button
        v-if="showSettings"
        icon="pi pi-cog"
        severity="secondary"
        text
        rounded
        size="small"
        aria-label="暱稱設定"
        class="discussion-settings-btn"
        @click="openNicknameDialog"
      />
    </div>

    <div ref="messagesRef" class="flex-1 overflow-auto p-3 flex flex-column gap-2">
      <div v-if="loading" class="flex-1 flex align-items-center justify-content-center">
        <ProgressSpinner class="app-progress-spinner" :strokeWidth="8" aria-label="載入中" />
      </div>
      <div
        v-else-if="!historyLoaded"
        class="flex flex-column align-items-center gap-2 text-sm"
        style="color: var(--text-secondary)"
      >
        <div>無法連線到討論區</div>
        <Button
          label="重新連線"
          icon="pi pi-refresh"
          severity="secondary"
          size="small"
          text
          @click="reconnectNow"
        />
      </div>
      <div v-else-if="messages.length === 0" class="text-sm" style="color: var(--text-secondary)">
        還沒有人發起討論，來當第一個吧！
      </div>

      <div v-for="msg in messages" :key="msg.id" class="message p-2.5">
        <div class="flex align-items-center justify-content-between gap-3">
          <div class="text-sm font-semibold">{{ msg.user_name }}</div>
          <div class="flex align-items-center gap-2">
            <div class="text-xs" style="color: var(--text-secondary)">
              {{ formatTime(msg.created_at) }}
            </div>
            <Button
              v-if="canDelete(msg)"
              icon="pi pi-trash"
              severity="danger"
              text
              size="small"
              rounded
              aria-label="刪除"
              class="discussion-delete-btn"
              @click="confirmDelete(msg)"
            />
          </div>
        </div>
        <div class="text-sm mt-1 whitespace-pre-wrap break-words">
          <div>{{ getMessageText(msg) }}</div>
          <div v-if="shouldShowToggle(msg)" class="flex justify-content-end mt-1">
            <button
              type="button"
              class="discussion-more-btn"
              @click="toggleExpanded(msg.id)"
              :aria-label="isExpanded(msg.id) ? '收合訊息' : '顯示更多訊息'"
            >
              {{ isExpanded(msg.id) ? '顯示較少' : '顯示更多' }}
              <i :class="`pi ${isExpanded(msg.id) ? 'pi-angle-up' : 'pi-angle-down'}`" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <div class="discussion-footer p-3 flex gap-2">
      <div class="flex-1 flex flex-column gap-1 min-w-0">
        <Textarea
          v-model="draft"
          placeholder="輸入訊息"
          class="w-full"
          :maxlength="MESSAGE_MAX_LENGTH"
          :disabled="!canSend"
          rows="1"
          style="resize: vertical"
          @keydown.enter.ctrl.exact.prevent="send"
          @keydown.enter.meta.exact.prevent="send"
        />
        <div class="text-xs flex justify-content-end" :style="{ color: messageLengthColor }">
          {{ messageLengthLabel }}
        </div>
      </div>
      <Button
        icon="pi pi-send"
        label="送出"
        severity="secondary"
        :disabled="!canSend || !draft.trim() || draft.length > MESSAGE_MAX_LENGTH"
        @click="send"
      />
    </div>

    <Dialog
      :visible="showNicknameDialog"
      @update:visible="(val) => !val && closeNicknameDialog()"
      :modal="true"
      :draggable="false"
      :style="{ width: '420px', maxWidth: '92vw' }"
      :autoFocus="false"
      :pt="{ root: { 'aria-label': '討論區設定', 'aria-labelledby': null } }"
    >
      <template #header>
        <div class="flex align-items-center gap-2.5">
          <i class="pi pi-cog text-2xl" />
          <div class="text-xl leading-tight font-semibold">討論區設定</div>
        </div>
      </template>
      <div class="flex flex-column gap-3">
        <div class="flex flex-column gap-2">
          <label class="font-semibold">暱稱</label>
          <InputText v-model="nicknameDraft" placeholder="輸入暱稱" maxlength="15" class="w-full" />
          <small class="text-xs" style="color: var(--text-secondary)">{{ nicknameHint }}</small>
        </div>
        <div class="flex flex-column gap-2">
          <label class="font-semibold">其他</label>
          <label class="flex align-items-center gap-2">
            <Checkbox
              v-model="desktopDefaultOpen"
              :binary="true"
              @change="handleDesktopDefaultOpenChange"
            />
            <span>預設開啟討論區</span>
          </label>
        </div>
      </div>

      <template #footer>
        <div class="flex justify-content-end gap-2">
          <Button
            label="取消"
            severity="secondary"
            @click="closeNicknameDialog"
            :disabled="nicknameSaving"
          />
          <Button
            label="儲存"
            severity="success"
            :loading="nicknameSaving"
            :disabled="!canSaveNickname"
            @click="saveNickname"
          />
        </div>
      </template>
    </Dialog>
  </div>
</template>

<script setup>
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { discussionService, userService } from '../api'
import { getCurrentUser } from '../utils/auth'
import { formatRelativeTime } from '../utils/time'
import { trackEvent, EVENTS } from '../utils/analytics'
import { getBooleanPreference, setBooleanPreference } from '../utils/usePreferences'
import { STORAGE_KEYS } from '../utils/storage'

const DESKTOP_DEFAULT_OPEN_KEY = STORAGE_KEYS.local.DISCUSSION_DESKTOP_DEFAULT_OPEN

const props = defineProps({
  courseId: {
    type: [Number, String],
    required: true,
  },
  archiveId: {
    type: [Number, String],
    required: true,
  },
  width: {
    type: String,
    default: '360px',
  },
  enabled: {
    type: Boolean,
    default: true,
  },
  showHeader: {
    type: Boolean,
    default: true,
  },
  showSettings: {
    type: Boolean,
    default: true,
  },
})

const emit = defineEmits(['desktop-default-open-change'])

const messages = ref([])
const loading = ref(false)
// True once initial history has loaded, so an empty list means "no messages" rather than "not connected".
const historyLoaded = ref(false)
const draft = ref('')

const toast = inject('toast', null)
const confirm = inject('confirm', null)

let pollTimer = null
let requestSeq = 0
const sending = ref(false)

const currentUser = computed(() => getCurrentUser())
const canSend = computed(
  () => props.enabled && historyLoaded.value && !sending.value && Boolean(currentUser.value)
)
const messagesRef = ref(null)

const profile = ref({ nickname: '', name: '' })
const showNicknameDialog = ref(false)
const nicknameDraft = ref('')
const nicknameSaving = ref(false)
const desktopDefaultOpen = ref(getBooleanPreference(DESKTOP_DEFAULT_OPEN_KEY, true))

const MESSAGE_MAX_LENGTH = 200
const MESSAGE_PREVIEW_LENGTH = 100
const POLL_INTERVAL_MS = 5000

const expandedById = ref({})

const nicknameHint = computed(() => {
  const trimmed = (nicknameDraft.value || '').trim()
  return `設定後，討論區會以暱稱顯示，留空以清除暱稱（${trimmed.length}/15）`
})

const canSaveNickname = computed(() => {
  return Boolean(currentUser.value) && !nicknameSaving.value
})

const messageLengthLabel = computed(() => {
  return `${String(draft.value ?? '').length}/${MESSAGE_MAX_LENGTH}`
})

const messageLengthColor = computed(() => {
  const len = (draft.value || '').length
  return len > MESSAGE_MAX_LENGTH ? 'var(--red-500)' : 'var(--text-secondary)'
})

function isExpanded(messageId) {
  return Boolean(expandedById.value?.[messageId])
}

function toggleExpanded(messageId) {
  expandedById.value = {
    ...(expandedById.value || {}),
    [messageId]: !isExpanded(messageId),
  }
}

function shouldShowToggle(msg) {
  const content = String(msg?.content ?? '')
  return content.length > MESSAGE_PREVIEW_LENGTH
}

function getMessageText(msg) {
  const content = String(msg?.content ?? '')
  if (isExpanded(msg?.id)) return content
  if (content.length <= MESSAGE_PREVIEW_LENGTH) return content
  return `${content.slice(0, MESSAGE_PREVIEW_LENGTH)}…`
}

function normalizeId(raw) {
  if (raw === null || raw === undefined) return null
  const n = typeof raw === 'string' ? Number(raw) : raw
  return Number.isFinite(n) ? n : null
}

function formatTime(val) {
  return formatRelativeTime(val)
}

function scrollToBottom() {
  const el = messagesRef.value
  if (!el) return
  el.scrollTop = el.scrollHeight
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function mergeMessages(list) {
  const byId = new Map()
  for (const item of list) {
    if (item && item.id !== undefined) {
      byId.set(item.id, item)
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.id - b.id)
}

async function loadMessages({ silent = false } = {}) {
  const seq = (requestSeq += 1)
  if (!props.enabled) return
  const courseId = normalizeId(props.courseId)
  const archiveId = normalizeId(props.archiveId)
  if (!courseId || !archiveId) return
  if (!currentUser.value) return

  if (!silent) {
    loading.value = true
    historyLoaded.value = false
  }

  try {
    const { data } = await discussionService.listArchiveMessages(courseId, archiveId, { limit: 50 })
    if (seq !== requestSeq) return
    const nextList = Array.isArray(data) ? mergeMessages(data) : []
    const prevLastId = messages.value[messages.value.length - 1]?.id
    const nextLastId = nextList[nextList.length - 1]?.id
    messages.value = nextList
    historyLoaded.value = true
    if (!silent || (nextLastId && nextLastId !== prevLastId)) {
      await nextTick()
      scrollToBottom()
    }
  } catch (error) {
    if (seq !== requestSeq) return
    if (!silent) {
      console.error('Failed to load discussion messages:', error)
      historyLoaded.value = false
    }
  } finally {
    if (seq === requestSeq && !silent) {
      loading.value = false
    }
  }
}

async function startDiscussion() {
  stopPolling()
  messages.value = []
  historyLoaded.value = false
  if (!props.enabled) return
  const courseId = normalizeId(props.courseId)
  const archiveId = normalizeId(props.archiveId)
  if (!courseId || !archiveId || !currentUser.value) return

  await loadMessages({ silent: false })
  if (!props.enabled) return
  pollTimer = setInterval(() => {
    void loadMessages({ silent: true })
  }, POLL_INTERVAL_MS)
}

async function send() {
  const rawContent = String(draft.value ?? '')
  if (!rawContent.trim() || sending.value) return
  const courseId = normalizeId(props.courseId)
  const archiveId = normalizeId(props.archiveId)
  if (!courseId || !archiveId) return

  sending.value = true
  draft.value = ''

  try {
    const { data } = await discussionService.sendArchiveMessage(courseId, archiveId, rawContent)
    trackEvent(EVENTS.DISCUSSION_SEND_MESSAGE, {
      courseId,
      archiveId,
      length: rawContent.length,
    })
    if (data) {
      const user = currentUser.value
      const preferredName = (profile.value.nickname || profile.value.name || '').trim()
      const normalized =
        user && preferredName && data.user_id === user.id
          ? { ...data, user_name: preferredName }
          : data
      messages.value = mergeMessages([...messages.value, normalized])
      await nextTick()
      scrollToBottom()
    }
  } catch (error) {
    if (!draft.value) {
      draft.value = rawContent
    }
    const detail = error?.response?.data?.detail
    toast?.add?.({
      severity: 'error',
      summary: '送出失敗',
      detail: typeof detail === 'string' && detail.trim() ? detail : '無法送出訊息，請稍後再試',
      life: 3000,
    })
  } finally {
    sending.value = false
  }
}

function reconnectNow() {
  void startDiscussion()
}

function canDelete(msg) {
  const user = currentUser.value
  if (!user) return false
  return Boolean(user.is_admin || msg.user_id === user.id)
}

async function deleteMessage(msg) {
  const courseId = normalizeId(props.courseId)
  const archiveId = normalizeId(props.archiveId)
  if (!courseId || !archiveId) return

  try {
    await discussionService.deleteArchiveMessage(courseId, archiveId, msg.id)
    // optimistic; server will also broadcast delete
    messages.value = messages.value.filter((m) => m.id !== msg.id)
  } catch (error) {
    console.error('Delete message error:', error)
    toast?.add?.({
      severity: 'error',
      summary: '刪除失敗',
      detail: '無法刪除訊息，請稍後再試',
      life: 3000,
    })
  }
}

function confirmDelete(msg) {
  if (!confirm?.require) {
    deleteMessage(msg)
    return
  }
  confirm.require({
    message: '確定要刪除這則訊息嗎？',
    header: '確認刪除',
    icon: 'pi pi-exclamation-triangle',
    accept: () => deleteMessage(msg),
  })
}

watch(
  () => [props.courseId, props.archiveId, props.enabled],
  () => {
    void startDiscussion()
  }
)

onMounted(() => {
  loadMe()
  void startDiscussion()
})

onBeforeUnmount(() => {
  stopPolling()
})

async function loadMe() {
  if (!currentUser.value) return
  try {
    const { data } = await userService.getMe()
    profile.value = {
      nickname: (data?.nickname || data?.name || '').trim(),
      name: (data?.name || '').trim(),
    }
  } catch {
    // ignore
  }
}

function openNicknameDialog() {
  nicknameDraft.value = (profile.value.nickname || profile.value.name || '').trim()
  desktopDefaultOpen.value = getBooleanPreference(DESKTOP_DEFAULT_OPEN_KEY, true)
  showNicknameDialog.value = true
}

function closeNicknameDialog() {
  showNicknameDialog.value = false
}

defineExpose({
  openNicknameDialog,
})

async function saveNickname() {
  if (!currentUser.value) return
  const nextNickname = (nicknameDraft.value || '').trim()

  nicknameSaving.value = true
  try {
    const { data } = await userService.updateMyNickname(nextNickname)
    const newNickname = (data?.nickname || data?.name || '').trim()
    profile.value.nickname = newNickname
    profile.value.name = (data?.name || profile.value.name || '').trim()

    messages.value = messages.value.map((m) =>
      m.user_id === currentUser.value.id ? { ...m, user_name: newNickname } : m
    )

    trackEvent(EVENTS.DISCUSSION_UPDATE_NICKNAME, {
      cleared: !nextNickname,
      length: nextNickname.length,
    })

    toast?.add?.({
      severity: 'success',
      summary: '儲存成功',
      detail: '討論區設定已儲存',
      life: 2500,
    })
    closeNicknameDialog()
  } catch (error) {
    console.error('Update nickname error:', error)
    const detail = error?.response?.data?.detail
    toast?.add?.({
      severity: 'error',
      summary: '更新失敗',
      detail: typeof detail === 'string' && detail.trim() ? detail : '無法更新暱稱，請稍後再試',
      life: 3000,
    })
  } finally {
    nicknameSaving.value = false
  }
}

function handleDesktopDefaultOpenChange() {
  const next = Boolean(desktopDefaultOpen.value)
  setBooleanPreference(DESKTOP_DEFAULT_OPEN_KEY, next)
  emit('desktop-default-open-change', next)
  trackEvent(EVENTS.DISCUSSION_SET_DEFAULT_OPEN, { enabled: next })
}
</script>

<style scoped>
.discussion-panel {
  min-width: 280px;
  max-width: 420px;
  overflow: hidden;
  background-color: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 12px;
}

.discussion-header {
  border-bottom: 1px solid var(--border-color);
}

.discussion-footer {
  border-top: 1px solid var(--border-color);
}

.message {
  border-radius: 8px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
}

:deep(.discussion-delete-btn.p-button) {
  width: 1.25rem;
  height: 1.25rem;
  padding: 0;
  min-width: 1.25rem;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

:deep(.discussion-delete-btn.p-button .p-button-icon) {
  font-size: 0.75rem;
}

:deep(.discussion-settings-btn.p-button) {
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  min-width: 1.5rem;
}

.discussion-more-btn {
  margin-left: 0.25rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  padding: 0.15rem 0.6rem;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  background: var(--bg-primary);
  color: var(--text-color);
  cursor: pointer;
  font-size: 0.875rem;
  line-height: 1.25rem;
}

.discussion-more-btn:hover {
  background: var(--bg-secondary);
}
</style>
