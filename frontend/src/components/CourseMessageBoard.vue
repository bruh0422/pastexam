<template>
  <section id="course-message-board" ref="boardRoot" class="course-message-board">
    <div class="board-header flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
      <div class="flex align-items-center gap-2">
        <i class="pi pi-comments text-lg" />
        <h3 class="m-0 text-lg font-semibold">課程留言板</h3>
        <Tag :value="`${messages.length}`" severity="secondary" />
        <span class="text-xs hidden md:inline" style="color: var(--text-secondary)">
          分享修課心得、老師風格、考試重點，或從雲端硬碟匯入 .txt 筆記
        </span>
      </div>
      <div class="flex align-items-center gap-2">
        <Button
          label="新增留言 / 筆記"
          icon="pi pi-plus"
          severity="success"
          size="small"
          @click="openCreateDialog"
        />
      </div>
    </div>

    <div v-if="loading" class="flex justify-content-center py-4">
      <ProgressSpinner class="app-progress-spinner" strokeWidth="8" aria-label="載入留言中" />
    </div>

    <div
      v-else-if="loadError"
      class="board-empty flex flex-column align-items-center gap-2 p-4 border-round text-sm"
    >
      <div>無法載入課程留言板</div>
      <Button
        label="重新載入"
        icon="pi pi-refresh"
        severity="secondary"
        size="small"
        text
        @click="fetchMessages"
      />
    </div>

    <div v-else-if="messages.length === 0" class="board-empty p-4 border-round text-sm">
      目前還沒有課程留言
    </div>

    <div v-else class="flex flex-column gap-3">
      <article
        v-for="msg in messages"
        :key="msg.id"
        class="message-card p-3 border-round"
        :class="{ 'message-card--pinned': msg.is_pinned }"
      >
        <div class="flex flex-wrap align-items-start justify-content-between gap-2">
          <div class="flex flex-wrap align-items-center gap-2 min-w-0">
            <Tag
              v-if="msg.is_pinned"
              value="置頂"
              icon="pi pi-thumbtack"
              severity="info"
              class="text-xs"
            />
            <span v-if="msg.title" class="font-semibold text-base break-words">
              {{ msg.title }}
            </span>
            <span class="text-sm font-medium" style="color: var(--text-secondary)">
              {{ msg.user_name }}
            </span>
            <span class="text-xs" style="color: var(--text-secondary)">
              {{ formatTime(msg.created_at) }}
              <template v-if="msg.updated_at && msg.updated_at !== msg.created_at">
                （已編輯）
              </template>
            </span>
          </div>

          <div class="flex align-items-center gap-1">
            <Button
              v-if="isAdmin"
              :icon="msg.is_pinned ? 'pi pi-bookmark-fill' : 'pi pi-bookmark'"
              :severity="msg.is_pinned ? 'info' : 'secondary'"
              text
              rounded
              size="small"
              :aria-label="msg.is_pinned ? '取消置頂' : '置頂留言'"
              :title="msg.is_pinned ? '取消置頂' : '置頂留言'"
              @click="togglePin(msg)"
            />
            <Button
              v-if="canModify(msg)"
              icon="pi pi-pencil"
              severity="secondary"
              text
              rounded
              size="small"
              aria-label="編輯留言"
              @click="openEditDialog(msg)"
            />
            <Button
              v-if="canModify(msg)"
              icon="pi pi-trash"
              severity="danger"
              text
              rounded
              size="small"
              aria-label="刪除留言"
              @click="confirmDelete(msg)"
            />
          </div>
        </div>

        <div class="message-body text-sm mt-2 whitespace-pre-wrap break-words">
          {{ getDisplayContent(msg) }}
        </div>

        <div v-if="shouldCollapse(msg)" class="flex justify-content-end mt-1">
          <button type="button" class="expand-btn text-xs" @click="toggleExpanded(msg.id)">
            {{ isExpanded(msg.id) ? '顯示較少' : '展開全文' }}
            <i :class="`pi ${isExpanded(msg.id) ? 'pi-angle-up' : 'pi-angle-down'}`" />
          </button>
        </div>
      </article>
    </div>

    <Dialog
      :visible="showComposerDialog"
      @update:visible="(val) => !val && closeComposerDialog()"
      :modal="true"
      :draggable="false"
      :closeOnEscape="false"
      :header="
        editingMessage ? '編輯課程留言' : `新增課程留言${courseName ? ` - ${courseName}` : ''}`
      "
      :style="{ width: '600px', maxWidth: '94vw' }"
      :autoFocus="false"
    >
      <div class="flex flex-column gap-3">
        <div class="flex flex-column gap-2">
          <div class="flex align-items-center justify-content-between gap-2">
            <label for="courseMessageTitle" class="font-medium">標題（選填）</label>
            <Button
              label="匯入 .txt 檔"
              icon="pi pi-file-import"
              severity="secondary"
              size="small"
              outlined
              @click="triggerTxtImport"
            />
            <input
              ref="txtInputRef"
              type="file"
              accept=".txt,text/plain"
              class="hidden"
              @change="handleTxtFileSelect"
            />
          </div>
          <InputText
            id="courseMessageTitle"
            v-model="form.title"
            maxlength="80"
            placeholder="例如：修課心得、老師出題風格（留空則為一般留言）"
            class="w-full"
          />
        </div>

        <div class="flex flex-column gap-2">
          <label for="courseMessageContent" class="font-medium">內容</label>
          <Textarea
            id="courseMessageContent"
            v-model="form.content"
            rows="8"
            maxlength="5000"
            autoResize
            placeholder="寫下課程心得、考試重點提醒，或貼上筆記內容..."
            class="w-full"
            :class="{ 'p-invalid': Boolean(formError) }"
          />
          <div class="flex justify-content-between align-items-center">
            <small v-if="formError" class="p-error">{{ formError }}</small>
            <small class="ml-auto" style="color: var(--text-secondary)">
              {{ form.content.length }} / {{ MAX_CONTENT_LENGTH }}
            </small>
          </div>
        </div>
      </div>

      <template #footer>
        <div class="flex justify-content-end gap-2">
          <Button
            label="取消"
            icon="pi pi-times"
            severity="secondary"
            @click="closeComposerDialog"
          />
          <Button
            :label="editingMessage ? '儲存變更' : '發布留言'"
            :icon="editingMessage ? 'pi pi-check' : 'pi pi-send'"
            severity="success"
            :loading="saving"
            :disabled="!form.content.trim()"
            @click="saveMessage"
          />
        </div>
      </template>
    </Dialog>
  </section>
</template>

<script setup>
import { ref, watch, inject } from 'vue'
import { courseService } from '../api'
import { formatRelativeTime } from '../utils/time'
import { isUnauthorizedError } from '../utils/http'

const MAX_CONTENT_LENGTH = 5000
const PREVIEW_CHAR_LIMIT = 360
const PREVIEW_LINE_LIMIT = 7

const props = defineProps({
  courseId: {
    type: [Number, String],
    required: true,
  },
  courseName: {
    type: String,
    default: '',
  },
  isAdmin: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['count-change'])

const toast = inject('toast', null)
const confirm = inject('confirm', null)

const boardRoot = ref(null)
const txtInputRef = ref(null)

const messages = ref([])
const loading = ref(false)
const loadError = ref(false)
const expandedIds = ref({})

const showComposerDialog = ref(false)
const editingMessage = ref(null)
const saving = ref(false)
const form = ref({
  title: '',
  content: '',
})
const formError = ref('')

let fetchSeq = 0

function notify(opts) {
  toast?.add?.(opts)
}

const formatTime = (value) => formatRelativeTime(value)

const canModify = (msg) => Boolean(props.isAdmin || msg?.is_mine)

const shouldCollapse = (msg) => {
  const text = msg?.content || ''
  if (text.length > PREVIEW_CHAR_LIMIT) return true
  return text.split('\n').length > PREVIEW_LINE_LIMIT
}

const isExpanded = (id) => Boolean(expandedIds.value[id])

const toggleExpanded = (id) => {
  expandedIds.value = {
    ...expandedIds.value,
    [id]: !expandedIds.value[id],
  }
}

const getDisplayContent = (msg) => {
  const text = msg?.content || ''
  if (!shouldCollapse(msg) || isExpanded(msg.id)) {
    return text
  }
  const lines = text.split('\n')
  if (lines.length > PREVIEW_LINE_LIMIT) {
    const sliced = lines.slice(0, PREVIEW_LINE_LIMIT).join('\n')
    return sliced.length > PREVIEW_CHAR_LIMIT
      ? `${sliced.slice(0, PREVIEW_CHAR_LIMIT)}...`
      : `${sliced}...`
  }
  return `${text.slice(0, PREVIEW_CHAR_LIMIT)}...`
}

const fetchMessages = async () => {
  const courseId = props.courseId
  if (!courseId || typeof courseService?.listCourseMessages !== 'function') {
    messages.value = []
    emit('count-change', 0)
    return
  }

  const seq = ++fetchSeq
  loading.value = true
  loadError.value = false
  try {
    const response = await courseService.listCourseMessages(courseId)
    if (seq !== fetchSeq) return
    const list = Array.isArray(response?.data) ? response.data : []
    messages.value = list
    emit('count-change', list.length)
  } catch (error) {
    if (seq !== fetchSeq) return
    console.error('Error fetching course messages:', error)
    loadError.value = true
    messages.value = []
    emit('count-change', 0)
  } finally {
    if (seq === fetchSeq) {
      loading.value = false
    }
  }
}

watch(
  () => props.courseId,
  () => {
    expandedIds.value = {}
    fetchMessages()
  },
  { immediate: true }
)

const openCreateDialog = () => {
  editingMessage.value = null
  form.value = { title: '', content: '' }
  formError.value = ''
  showComposerDialog.value = true
}

const openEditDialog = (msg) => {
  editingMessage.value = msg
  form.value = {
    title: msg.title || '',
    content: msg.content || '',
  }
  formError.value = ''
  showComposerDialog.value = true
}

const closeComposerDialog = () => {
  showComposerDialog.value = false
  editingMessage.value = null
  formError.value = ''
}

const triggerTxtImport = () => {
  txtInputRef.value?.click?.()
}

const handleTxtFileSelect = async (event) => {
  const file = event?.target?.files?.[0]
  if (event?.target) {
    event.target.value = ''
  }
  if (!file) return

  try {
    const rawText = (await file.text()).replace(/\r\n/g, '\n').trim()
    if (!rawText) {
      notify({
        severity: 'warn',
        summary: '檔案空白',
        detail: '選擇的 .txt 檔案沒有文字內容',
        life: 3000,
      })
      return
    }
    if (!form.value.title.trim()) {
      form.value.title = file.name.replace(/\.txt$/i, '').slice(0, 80)
    }
    if (rawText.length > MAX_CONTENT_LENGTH) {
      form.value.content = rawText.slice(0, MAX_CONTENT_LENGTH)
      notify({
        severity: 'warn',
        summary: '內容已截斷',
        detail: `.txt 內容超過 ${MAX_CONTENT_LENGTH} 字上限，已自動截斷前 ${MAX_CONTENT_LENGTH} 字`,
        life: 4000,
      })
    } else {
      form.value.content = rawText
    }
    formError.value = ''
  } catch (error) {
    console.error('Failed to read txt file:', error)
    notify({
      severity: 'error',
      summary: '讀取失敗',
      detail: '無法讀取選擇的文字檔',
      life: 3000,
    })
  }
}

const saveMessage = async () => {
  const content = (form.value.content || '').trim()
  const title = (form.value.title || '').trim()
  if (!content) {
    formError.value = '請輸入留言內容'
    return
  }
  if (content.length > MAX_CONTENT_LENGTH) {
    formError.value = `內容不可超過 ${MAX_CONTENT_LENGTH} 字`
    return
  }

  saving.value = true
  try {
    const payload = { title: title || null, content }
    if (editingMessage.value) {
      const { data } = await courseService.updateCourseMessage(
        props.courseId,
        editingMessage.value.id,
        payload
      )
      messages.value = messages.value.map((item) => (item.id === data.id ? data : item))
      notify({
        severity: 'success',
        summary: '更新成功',
        detail: '課程留言已更新',
        life: 2500,
      })
    } else {
      const { data } = await courseService.createCourseMessage(props.courseId, payload)
      const pinned = messages.value.filter((m) => m.is_pinned)
      const regular = messages.value.filter((m) => !m.is_pinned)
      messages.value = [...pinned, data, ...regular]
      emit('count-change', messages.value.length)
      notify({
        severity: 'success',
        summary: '發布成功',
        detail: '已新增課程留言',
        life: 2500,
      })
    }
    closeComposerDialog()
  } catch (error) {
    console.error('Failed to save course message:', error)
    if (isUnauthorizedError(error)) return
    const detail = error?.response?.data?.detail
    notify({
      severity: 'error',
      summary: '儲存失敗',
      detail: typeof detail === 'string' && detail.trim() ? detail : '無法儲存課程留言',
      life: 3000,
    })
  } finally {
    saving.value = false
  }
}

const togglePin = async (msg) => {
  try {
    const { data } = await courseService.updateCourseMessage(props.courseId, msg.id, {
      is_pinned: !msg.is_pinned,
    })
    const updated = messages.value.map((item) => (item.id === data.id ? data : item))
    messages.value = updated.sort((a, b) => {
      if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) {
        return a.is_pinned ? -1 : 1
      }
      return b.id - a.id
    })
    notify({
      severity: 'success',
      summary: data.is_pinned ? '已置頂' : '已取消置頂',
      life: 2000,
    })
  } catch (error) {
    console.error('Failed to toggle pin:', error)
    if (isUnauthorizedError(error)) return
    notify({
      severity: 'error',
      summary: '操作失敗',
      detail: '無法變更置頂狀態',
      life: 3000,
    })
  }
}

const performDelete = async (msg) => {
  try {
    await courseService.deleteCourseMessage(props.courseId, msg.id)
    messages.value = messages.value.filter((item) => item.id !== msg.id)
    emit('count-change', messages.value.length)
    notify({
      severity: 'success',
      summary: '刪除成功',
      detail: '已刪除課程留言',
      life: 2500,
    })
  } catch (error) {
    console.error('Failed to delete course message:', error)
    if (isUnauthorizedError(error)) return
    notify({
      severity: 'error',
      summary: '刪除失敗',
      detail: '無法刪除課程留言',
      life: 3000,
    })
  }
}

const confirmDelete = (msg) => {
  if (!confirm?.require) {
    performDelete(msg)
    return
  }
  confirm.require({
    message: `確定要刪除${msg.title ? `「${msg.title}」` : '這則留言'}嗎？`,
    header: '刪除確認',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    rejectLabel: '取消',
    acceptLabel: '刪除',
    accept: () => performDelete(msg),
  })
}

const scrollIntoView = () => {
  boardRoot.value?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
}

defineExpose({
  messages,
  loading,
  loadError,
  showComposerDialog,
  editingMessage,
  form,
  formError,
  fetchMessages,
  openCreateDialog,
  openEditDialog,
  closeComposerDialog,
  handleTxtFileSelect,
  saveMessage,
  togglePin,
  confirmDelete,
  toggleExpanded,
  scrollIntoView,
})
</script>

<style scoped>
.course-message-board {
  border-top: 1px solid var(--border-color);
  padding-top: 1.25rem;
}

.board-empty {
  background: var(--bg-secondary);
  border: 1px dashed var(--border-color);
  color: var(--text-secondary);
}

.message-card {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
}

.message-card--pinned {
  border-color: var(--p-primary-400, #60a5fa);
}

.message-body {
  color: var(--text-primary);
  line-height: 1.65;
}

.expand-btn {
  background: transparent;
  border: 0;
  color: var(--p-primary-500, #3b82f6);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.15rem 0;
}

.expand-btn:hover {
  text-decoration: underline;
}
</style>
