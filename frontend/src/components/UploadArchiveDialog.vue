<template>
  <div>
    <Dialog
      :visible="modelValue"
      @update:visible="$emit('update:modelValue', $event)"
      :modal="true"
      :draggable="false"
      :closeOnEscape="false"
      :style="{ width: uploadMode === 'batch' ? '920px' : '700px', maxWidth: '95vw' }"
      :autoFocus="false"
      :pt="{ root: { 'aria-label': '上傳考古題', 'aria-labelledby': null } }"
    >
      <template #header>
        <div class="flex align-items-center justify-between w-full gap-3 pr-2 flex-wrap">
          <div class="flex align-items-center gap-2.5">
            <i class="pi pi-cloud-upload text-2xl" />
            <div class="text-xl leading-tight font-semibold">上傳考古題</div>
          </div>
          <div class="flex align-items-center gap-1">
            <Button
              label="單檔上傳"
              size="small"
              :severity="uploadMode === 'single' ? 'primary' : 'secondary'"
              :outlined="uploadMode !== 'single'"
              :disabled="uploading"
              @click="uploadMode = 'single'"
            />
            <Button
              label="批量上傳"
              size="small"
              :severity="uploadMode === 'batch' ? 'primary' : 'secondary'"
              :outlined="uploadMode !== 'batch'"
              :disabled="uploading"
              @click="uploadMode = 'batch'"
            />
          </div>
        </div>
      </template>
      <Stepper
        v-if="uploadMode === 'single'"
        :value="uploadStep"
        @update:value="uploadStep = $event"
        linear
      >
        <StepList>
          <Step value="1">選擇課程</Step>
          <Step value="2">考試資訊</Step>
          <Step value="3">上傳檔案</Step>
          <Step value="4">確認資訊</Step>
        </StepList>

        <StepPanels>
          <StepPanel v-slot="{ activateCallback }" value="1">
            <div class="flex flex-column gap-4">
              <div class="flex flex-column gap-2">
                <label>課程類別</label>
                <Select
                  v-model="form.category"
                  :options="categoryOptions"
                  optionLabel="name"
                  optionValue="value"
                  placeholder="選擇課程類別"
                  class="w-full"
                />
              </div>

              <div class="flex flex-column gap-2">
                <label>課程名稱</label>
                <AutoComplete
                  v-model="form.subject"
                  :suggestions="availableSubjects"
                  @complete="searchSubject"
                  @option-select="onSubjectSelect"
                  @focus="() => searchSubject({ query: '' })"
                  @click="() => searchSubject({ query: '' })"
                  optionLabel="name"
                  placeholder="搜尋或輸入課程名稱"
                  class="w-full"
                  :disabled="!form.category"
                  dropdown
                  completeOnFocus
                  :minLength="0"
                  autoHighlight="true"
                >
                  <template #item="{ item }">
                    <div>{{ item.name }}</div>
                  </template>
                </AutoComplete>
                <small class="text-gray-500">如果課程名稱不在列表上，可自行輸入新增</small>
              </div>

              <div class="flex flex-column gap-2">
                <label>授課教授</label>
                <AutoComplete
                  :modelValue="form.professor"
                  @update:modelValue="(val) => (form.professor = val)"
                  :suggestions="availableProfessors"
                  @complete="searchProfessor"
                  @option-select="onProfessorSelect"
                  @focus="() => searchProfessor({ query: '' })"
                  @click="() => searchProfessor({ query: '' })"
                  optionLabel="name"
                  placeholder="搜尋或輸入授課教授"
                  class="w-full"
                  :disabled="!form.subject"
                  dropdown
                  completeOnFocus
                  :minLength="0"
                  autoHighlight="true"
                >
                  <template #item="{ item }">
                    <div>{{ item.name }}</div>
                  </template>
                </AutoComplete>
                <small class="text-gray-500">如果授課教授不在列表上，可自行輸入新增</small>
              </div>
            </div>
            <div class="flex pt-6 justify-end">
              <Button
                label="下一步"
                icon="pi pi-arrow-right"
                @click="activateCallback('2')"
                :disabled="!canGoToStep2"
              />
            </div>
          </StepPanel>

          <StepPanel v-slot="{ activateCallback }" value="2">
            <div class="flex flex-column gap-4">
              <div class="flex flex-column gap-2">
                <label>考試年份</label>
                <DatePicker
                  v-model="form.academicYear"
                  view="year"
                  dateFormat="yy"
                  :showIcon="true"
                  placeholder="選擇考試年份"
                  class="w-full"
                  :maxDate="new Date()"
                  :minDate="new Date(2000, 0, 1)"
                />
              </div>

              <div class="flex flex-column gap-2">
                <label>考試類型</label>
                <Select
                  v-model="form.type"
                  :options="archiveTypeOptions"
                  optionLabel="name"
                  optionValue="value"
                  placeholder="選擇考試或資料類型"
                  class="w-full"
                />
              </div>

              <div class="flex flex-column gap-2">
                <label for="filename-input">考試名稱</label>
                <div class="relative w-full">
                  <InputText
                    id="filename-input"
                    v-model="form.filename"
                    placeholder="輸入考試名稱"
                    class="w-full pr-8"
                    :class="{
                      'p-invalid': form.filename && !isFilenameValid,
                    }"
                    :maxlength="30"
                    @input="validateFilename"
                  />
                  <i
                    v-if="isFilenameValid && form.filename"
                    class="pi pi-check text-green-500 absolute right-3 top-1/2 -mt-2"
                  />
                  <i
                    v-else-if="form.filename"
                    class="pi pi-times text-red-500 absolute right-3 top-1/2 -mt-2"
                  />
                </div>
                <small v-if="form.filename && !isFilenameValid" class="p-error">
                  名稱格式必須是小寫英文，如需加入數字需加在結尾（如：midterm1、final、quiz3）
                </small>
                <small v-else class="text-gray-500">
                  請輸入小寫英文，如需加入數字需加在結尾（如：midterm1、final、quiz3）
                </small>
              </div>

              <div class="flex align-items-center gap-2">
                <Checkbox v-model="form.hasAnswers" :binary="true" />
                <label>附解答</label>
              </div>
            </div>
            <div class="flex pt-6 justify-between">
              <Button
                label="上一步"
                icon="pi pi-arrow-left"
                severity="secondary"
                @click="activateCallback('1')"
              />
              <Button
                label="下一步"
                icon="pi pi-arrow-right"
                @click="activateCallback('3')"
                :disabled="!canGoToStep3"
              />
            </div>
          </StepPanel>

          <StepPanel v-slot="{ activateCallback }" value="3">
            <div class="flex flex-column gap-4">
              <FileUpload
                ref="fileUpload"
                accept=".pdf,.docx,.ppt,.pptx,.zip,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/zip"
                :maxFileSize="25 * 1024 * 1024"
                class="w-full"
                @select="onFileSelect"
                :multiple="false"
                :auto="false"
              >
                <template #header="{ chooseCallback }">
                  <div class="flex justify-between items-center flex-1 gap-4">
                    <div class="flex gap-2">
                      <Button
                        @click="chooseCallback()"
                        icon="pi pi-file"
                        rounded
                        outlined
                        severity="secondary"
                        label="選擇檔案"
                      ></Button>
                    </div>
                    <div v-if="form.file" class="text-sm text-500">
                      {{ formatFileSize(form.file.size) }} / 25MB
                    </div>
                  </div>
                </template>

                <template #content="{ removeFileCallback }">
                  <div v-if="form.file" class="flex flex-col gap">
                    <div class="p-4 surface-50 border-1 border-round">
                      <div class="flex align-items-center gap-3">
                        <i
                          :class="isSelectedFilePdf ? 'pi pi-file-pdf' : 'pi pi-file'"
                          class="text-2xl"
                        ></i>
                        <div class="flex-1">
                          <div class="font-semibold text-overflow-ellipsis overflow-hidden">
                            {{ form.file.name }}
                          </div>
                          <div class="text-sm text-500">
                            {{ formatFileSize(form.file.size) }}
                          </div>
                        </div>
                        <Button
                          icon="pi pi-times"
                          @click="clearSelectedFile(removeFileCallback)"
                          outlined
                          rounded
                          severity="danger"
                          size="small"
                        />
                      </div>
                    </div>
                  </div>
                </template>

                <template #empty>
                  <div
                    v-if="!form.file"
                    class="flex align-items-center justify-content-center flex-column p-5 border-1 border-dashed border-round"
                  >
                    <i
                      class="pi pi-cloud-upload border-2 border-round p-5 text-4xl text-500 mb-3"
                    ></i>
                    <p class="m-0 text-600">將檔案拖放至此處以上傳</p>
                    <p class="m-0 text-sm text-500 mt-2">
                      支援 PDF、DOCX、PPT、PPTX、ZIP 檔案，檔案大小最大 25MB
                    </p>
                  </div>
                </template>
              </FileUpload>
            </div>
            <div class="flex pt-6 justify-between">
              <Button
                label="上一步"
                icon="pi pi-arrow-left"
                severity="secondary"
                @click="activateCallback('2')"
              />
              <Button
                label="下一步"
                icon="pi pi-arrow-right"
                @click="activateCallback('4')"
                :disabled="!form.file"
              />
            </div>
          </StepPanel>

          <StepPanel v-slot="{ activateCallback }" value="4">
            <div class="flex flex-column gap-4">
              <div class="flex flex-column gap-2 p-3 surface-ground border-round">
                <div>
                  <strong>課程類別：</strong>
                  {{ getCategoryName(form.category) }}
                </div>
                <div>
                  <strong>課程名稱：</strong>
                  {{ form.subject || '' }}
                </div>
                <div><strong>授課教授：</strong> {{ form.professor }}</div>
                <div>
                  <strong>考試年份：</strong>
                  {{ form.academicYear?.getFullYear() }}
                </div>
                <div>
                  <strong>考試類型：</strong>
                  {{ getTypeName(form.type) }}
                </div>
                <div><strong>考試名稱：</strong> {{ form.filename }}</div>
                <div>
                  <strong>附解答：</strong>
                  {{ form.hasAnswers ? '是' : '否' }}
                </div>
              </div>
            </div>
            <div class="flex pt-6 justify-between">
              <Button
                label="上一步"
                icon="pi pi-arrow-left"
                severity="secondary"
                @click="activateCallback('3')"
              />
              <div class="flex gap-2.5">
                <Button
                  v-if="isSelectedFilePdf"
                  icon="pi pi-eye"
                  label="預覽"
                  severity="secondary"
                  @click="previewUploadFile"
                />
                <Button
                  label="上傳"
                  icon="pi pi-upload"
                  severity="success"
                  @click="handleUpload"
                  :loading="uploading"
                  :disabled="!canUpload"
                />
              </div>
            </div>
          </StepPanel>
        </StepPanels>
      </Stepper>

      <div v-else class="flex flex-column gap-4">
        <div class="p-3 surface-ground border-round flex flex-column gap-3">
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div class="flex flex-column gap-1">
              <label class="text-sm font-medium">課程類別</label>
              <Select
                v-model="form.category"
                :options="categoryOptions"
                optionLabel="name"
                optionValue="value"
                placeholder="選擇課程類別"
                class="w-full"
                :disabled="uploading"
              />
            </div>

            <div class="flex flex-column gap-1">
              <label class="text-sm font-medium">課程名稱</label>
              <AutoComplete
                v-model="form.subject"
                :suggestions="availableSubjects"
                @complete="searchSubject"
                @option-select="onSubjectSelect"
                @focus="() => searchSubject({ query: '' })"
                @click="() => searchSubject({ query: '' })"
                optionLabel="name"
                placeholder="搜尋或輸入課程名稱"
                class="w-full"
                :disabled="!form.category || uploading"
                dropdown
                completeOnFocus
                :minLength="0"
                autoHighlight="true"
              >
                <template #item="{ item }">
                  <div>{{ item.name }}</div>
                </template>
              </AutoComplete>
            </div>

            <div class="flex flex-column gap-1">
              <label class="text-sm font-medium">預設授課教授</label>
              <AutoComplete
                :modelValue="form.professor"
                @update:modelValue="(val) => (form.professor = val)"
                :suggestions="availableProfessors"
                @complete="searchProfessor"
                @option-select="onProfessorSelect"
                @focus="() => searchProfessor({ query: '' })"
                @click="() => searchProfessor({ query: '' })"
                optionLabel="name"
                placeholder="搜尋或輸入授課教授"
                class="w-full"
                :disabled="!form.subject || uploading"
                dropdown
                completeOnFocus
                :minLength="0"
                autoHighlight="true"
              >
                <template #item="{ item }">
                  <div>{{ item.name }}</div>
                </template>
              </AutoComplete>
            </div>
          </div>

          <div class="flex flex-wrap align-items-end gap-3 pt-1">
            <div class="flex flex-column gap-1">
              <label class="text-xs text-500">預設年份（選填）</label>
              <input
                v-model.number="batchDefaultYear"
                type="number"
                min="2000"
                :max="currentYear"
                placeholder="例如 2024"
                :disabled="uploading"
                class="p-inputtext p-component w-32"
              />
            </div>
            <div class="flex flex-column gap-1">
              <label class="text-xs text-500">預設類型（選填）</label>
              <Select
                v-model="batchDefaultType"
                :options="archiveTypeOptions"
                optionLabel="name"
                optionValue="value"
                placeholder="選擇類型"
                class="w-40"
                :disabled="uploading"
                showClear
              />
            </div>
            <Button
              label="套用預設值至待上傳項目"
              icon="pi pi-check-square"
              severity="secondary"
              size="small"
              outlined
              :disabled="uploading || batchUploadableItems.length === 0"
              @click="applyBatchDefaults"
            />
          </div>
        </div>

        <FileUpload
          ref="batchFileUpload"
          accept=".pdf,.docx,.ppt,.pptx,.zip,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/zip"
          :maxFileSize="25 * 1024 * 1024"
          class="w-full"
          @select="onBatchFilesSelect"
          :multiple="true"
          :auto="false"
        >
          <template #header="{ chooseCallback }">
            <div class="flex justify-between items-center flex-1 gap-4">
              <Button
                @click="chooseCallback()"
                icon="pi pi-folder-open"
                rounded
                outlined
                severity="secondary"
                label="選擇多個檔案"
                :disabled="uploading"
              />
              <div class="text-sm text-500">
                已加入 {{ batchItems.length }} 個檔案（會自動依檔名推測年份與類型）
              </div>
            </div>
          </template>
          <template #content>
            <div></div>
          </template>
          <template #empty>
            <div
              class="flex align-items-center justify-content-center flex-column p-4 border-1 border-dashed border-round"
            >
              <i class="pi pi-cloud-upload text-3xl text-500 mb-2"></i>
              <p class="m-0 text-600">將多個檔案拖放至此處，或點擊上方按鈕選取</p>
              <p class="m-0 text-xs text-500 mt-1">
                支援 PDF、DOCX、PPT、PPTX、ZIP 檔案，單檔上限 25MB
              </p>
            </div>
          </template>
        </FileUpload>

        <div
          v-if="batchItems.length > 0"
          class="flex flex-column gap-2 max-h-[340px] overflow-y-auto pr-1"
        >
          <div
            v-for="item in batchItems"
            :key="item.id"
            class="p-3 surface-50 border-1 border-round flex flex-column gap-2"
          >
            <div class="flex align-items-center justify-between gap-2 flex-wrap">
              <div class="flex align-items-center gap-2 min-w-0">
                <i
                  :class="isPdfFile(item.file) ? 'pi pi-file-pdf' : 'pi pi-file'"
                  class="text-lg"
                />
                <span class="font-medium text-sm truncate max-w-[320px]" :title="item.file.name">
                  {{ item.file.name }}
                </span>
                <span class="text-xs text-500">({{ formatFileSize(item.file.size) }})</span>
              </div>
              <div class="flex align-items-center gap-2">
                <span
                  class="text-xs px-2 py-0.5 border-round font-medium"
                  :class="batchStatusClass(item.status)"
                >
                  {{ batchStatusLabel(item.status) }}
                </span>
                <Button
                  v-if="isPdfFile(item.file)"
                  icon="pi pi-eye"
                  text
                  rounded
                  size="small"
                  severity="secondary"
                  aria-label="預覽檔案"
                  @click="
                    previewFile(
                      item.file,
                      item.filename,
                      item.academicYear,
                      item.type,
                      item.professor
                    )
                  "
                />
                <Button
                  icon="pi pi-times"
                  text
                  rounded
                  size="small"
                  severity="danger"
                  aria-label="移除檔案"
                  :disabled="uploading || item.status === 'success'"
                  @click="removeBatchItem(item.id)"
                />
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-12 gap-2 align-items-center">
              <div class="md:col-span-4 flex flex-column gap-1">
                <label class="text-xs text-500">顯示名稱</label>
                <InputText
                  v-model="item.filename"
                  placeholder="輸入檔案名稱"
                  :maxlength="100"
                  :disabled="uploading || item.status === 'success'"
                  class="w-full"
                />
              </div>
              <div class="md:col-span-2 flex flex-column gap-1">
                <label class="text-xs text-500">年份</label>
                <input
                  v-model.number="item.academicYear"
                  type="number"
                  min="2000"
                  :max="currentYear"
                  placeholder="例如 2024"
                  :disabled="uploading || item.status === 'success'"
                  class="p-inputtext p-component w-full"
                />
              </div>
              <div class="md:col-span-2 flex flex-column gap-1">
                <label class="text-xs text-500">類型</label>
                <Select
                  v-model="item.type"
                  :options="archiveTypeOptions"
                  optionLabel="name"
                  optionValue="value"
                  placeholder="類型"
                  class="w-full"
                  :disabled="uploading || item.status === 'success'"
                />
              </div>
              <div class="md:col-span-3 flex flex-column gap-1">
                <label class="text-xs text-500">教授</label>
                <InputText
                  v-model="item.professor"
                  placeholder="授課教授"
                  :disabled="uploading || item.status === 'success'"
                  class="w-full"
                />
              </div>
              <div class="md:col-span-1 flex align-items-center gap-1 pt-4">
                <Checkbox
                  v-model="item.hasAnswers"
                  :binary="true"
                  :disabled="uploading || item.status === 'success'"
                />
                <span class="text-xs">解答</span>
              </div>
            </div>

            <small v-if="item.status === 'error' && item.error" class="p-error">
              {{ item.error }}
            </small>
          </div>
        </div>

        <div v-if="uploading || batchProgress.completed > 0" class="flex flex-column gap-1">
          <div class="flex justify-between text-xs text-600">
            <span>
              進度：{{ batchProgress.completed }} / {{ batchProgress.total }}，成功
              {{ batchProgress.succeeded }}，失敗 {{ batchProgress.failed }}
            </span>
          </div>
          <div class="w-full bg-surface-200 border-round overflow-hidden" style="height: 8px">
            <div
              class="bg-primary h-full transition-all duration-200"
              :style="{
                width:
                  batchProgress.total > 0
                    ? `${Math.round((batchProgress.completed / batchProgress.total) * 100)}%`
                    : '0%',
              }"
            ></div>
          </div>
        </div>

        <div class="flex pt-2 justify-between align-items-center">
          <Button
            label="清空清單"
            icon="pi pi-trash"
            severity="secondary"
            outlined
            :disabled="uploading || batchItems.length === 0"
            @click="clearBatchItems"
          />
          <Button
            :label="
              batchProgress.failed > 0 && batchProgress.pending === 0
                ? `重試失敗項目 (${batchProgress.failed})`
                : `開始批量上傳 (${batchUploadableItems.length})`
            "
            icon="pi pi-upload"
            severity="success"
            :loading="uploading"
            :disabled="!canBatchUpload"
            @click="handleBatchUpload"
          />
        </div>
      </div>
    </Dialog>

    <PdfPreviewModal
      v-if="uploadPreviewMounted"
      :visible="showUploadPreview"
      @update:visible="showUploadPreview = $event"
      :previewUrl="uploadPreviewUrl"
      :title="previewMeta.title"
      :academicYear="previewMeta.academicYear"
      :archiveType="previewMeta.archiveType"
      :courseName="normalizeTextValue(form.subject)"
      :professorName="previewMeta.professorName"
      :loading="uploadPreviewLoading"
      :error="uploadPreviewError"
      :showDownload="false"
      @hide="closeUploadPreview"
      @error="handleUploadPreviewError"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, defineAsyncComponent } from 'vue'
import { useToast } from 'primevue/usetoast'
import { courseService, archiveService } from '../api'
import { PDFDocument } from 'pdf-lib'
import { trackEvent, EVENTS } from '../utils/analytics'
import { isUnauthorizedError } from '../utils/http'
import { useMountOnce } from '../utils/useMountOnce'
import { useCourseCategories } from '../utils/useCourseCategories'
import { useArchiveTypes } from '../utils/useArchiveTypes'
import { parseBatchArchiveFilename } from '../utils/batchUploadParser'

const PdfPreviewModal = defineAsyncComponent(() => import('./PdfPreviewModal.vue'))

const props = defineProps({
  modelValue: {
    type: Boolean,
    required: true,
  },
  coursesList: {
    type: Object,
    required: true,
  },
})

const emit = defineEmits(['update:modelValue', 'upload-success'])

const toast = useToast()
const { categoryOptions, fetchCategories, getCategoryName } = useCourseCategories()
const { archiveTypeOptions, fetchArchiveTypes, getArchiveTypeName: getTypeName } = useArchiveTypes()

const MAX_FILE_BYTES = 25 * 1024 * 1024

// Backend 400 details shown to the user in Chinese
const UPLOAD_ERROR_MESSAGES = {
  'File size exceeds 10MB limit': '檔案超過大小上限',
  'File size must be between 1 byte and 25MB': '檔案超過 25MB 上限',
  'File is not a valid PDF': '檔案不是有效的 PDF',
  'Only PDF files are allowed': '僅接受 PDF 檔案',
  'Only .pdf, .ppt, .pptx, and .zip files are allowed': '僅接受 PDF、PPT、PPTX 或 ZIP 檔案',
  'Only .pdf, .docx, .ppt, .pptx, and .zip files are allowed':
    '僅接受 PDF、DOCX、PPT、PPTX 或 ZIP 檔案',
}

class PdfPrepareError extends Error {}

const isPdfFile = (file) =>
  Boolean(file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')))

const isSelectedFilePdf = computed(() => isPdfFile(form.value.file))

const describeInvalidFile = (file) => {
  const allowed =
    isPdfFile(file) ||
    /\.(docx|ppt|pptx|zip)$/i.test(file.name || '') ||
    [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/zip',
      'application/x-zip-compressed',
    ].includes(file.type)
  if (!allowed) return '僅接受 PDF、DOCX、PPT、PPTX 或 ZIP 檔案'
  if (file.size > MAX_FILE_BYTES) return '檔案超過 25MB 上限'
  return null
}

// Strip author and other metadata so uploads stay anonymous
const prepareAnonymousPdf = async (file) => {
  let pdfDoc
  try {
    pdfDoc = await PDFDocument.load(await file.arrayBuffer())
  } catch (error) {
    console.error('PDF load error:', error)
    throw new PdfPrepareError(
      /is encrypted/.test(error?.message || '')
        ? '此 PDF 有密碼保護或使用限制，無法處理。請用瀏覽器開啟後「列印」另存為 PDF，再上傳新的檔案。'
        : '無法讀取這個 PDF，請確認檔案沒有損毀。'
    )
  }
  pdfDoc.setTitle('')
  pdfDoc.setAuthor('')
  pdfDoc.setSubject('')
  pdfDoc.setKeywords([])
  pdfDoc.setProducer('')
  pdfDoc.setCreator('')
  pdfDoc.setCreationDate(new Date())
  pdfDoc.setModificationDate(new Date())
  const pdfBytes = await pdfDoc.save()
  return new File([new Blob([pdfBytes], { type: 'application/pdf' })], file.name, {
    type: 'application/pdf',
  })
}

const describeUploadError = (error) => {
  if (error instanceof PdfPrepareError) return error.message
  const status = error?.response?.status
  if (status === 429) return '上傳次數已達上限，請稍後再試'
  const detail = error?.response?.data?.detail
  if (status === 400 && typeof detail === 'string') {
    if (detail.endsWith('cannot be empty')) return '課程、教授與考試名稱不可空白'
    if (UPLOAD_ERROR_MESSAGES[detail]) return UPLOAD_ERROR_MESSAGES[detail]
  }
  return '發生錯誤，請稍後再試'
}

const form = ref({
  category: null,
  subject: null,
  subjectId: null,
  professor: null,
  filename: '',
  type: null,
  hasAnswers: false,
  academicYear: null,
  file: null,
})

const uploadStep = ref('1')
const uploadMode = ref('single')
const uploading = ref(false)
const fileUpload = ref(null)
const batchFileUpload = ref(null)
const uploadFormProfessors = ref([])
const isFilenameValid = ref(false)
const batchItems = ref([])
const batchDefaultYear = ref(null)
const batchDefaultType = ref(null)
let nextBatchItemId = 1

const currentYear = new Date().getFullYear()

const showUploadPreview = ref(false)
const uploadPreviewMounted = useMountOnce(showUploadPreview)
const uploadPreviewUrl = ref('')
const uploadPreviewLoading = ref(false)
const uploadPreviewError = ref(false)
const previewMeta = ref({
  title: '',
  academicYear: null,
  archiveType: '',
  professorName: '',
})

const normalizeTextValue = (val) => (typeof val === 'string' ? val : val?.name || '').trim()

const batchUploadableItems = computed(() =>
  batchItems.value.filter((item) => item.status === 'pending' || item.status === 'error')
)

const batchProgress = computed(() => {
  const total = batchItems.value.length
  const succeeded = batchItems.value.filter((item) => item.status === 'success').length
  const failed = batchItems.value.filter((item) => item.status === 'error').length
  const pending = batchItems.value.filter((item) => item.status === 'pending').length
  return {
    total,
    completed: succeeded + failed,
    succeeded,
    failed,
    pending,
  }
})

const isValidAcademicYear = (year) => Number.isInteger(year) && year >= 2000 && year <= currentYear

const canBatchUpload = computed(() => {
  if (!form.value.category || !normalizeTextValue(form.value.subject)) return false
  if (batchUploadableItems.value.length === 0) return false
  return batchUploadableItems.value.every(
    (item) =>
      normalizeTextValue(item.filename).length > 0 &&
      normalizeTextValue(item.professor).length > 0 &&
      isValidAcademicYear(Number(item.academicYear)) &&
      Boolean(item.type)
  )
})

const availableSubjects = ref([])
const availableProfessors = ref([])

const canGoToStep2 = computed(() => {
  return form.value.category && form.value.subject && form.value.professor
})

const canGoToStep3 = computed(() => {
  return form.value.academicYear && form.value.type && form.value.filename && isFilenameValid.value
})

const canUpload = computed(() => {
  return (
    form.value.file &&
    form.value.category &&
    form.value.subject &&
    form.value.professor &&
    form.value.academicYear &&
    form.value.type &&
    form.value.filename
  )
})

function validateFilename() {
  const regex = /^[a-z]+[0-9]*$/
  isFilenameValid.value = regex.test(form.value.filename)
}

function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes'

  const k = 1024
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))

  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

async function fetchProfessorsForSubject(subjectId) {
  if (!subjectId) return

  try {
    const response = await courseService.getCourseArchives(subjectId)
    const archiveData = response.data

    const uniqueProfessors = new Set()
    archiveData.forEach((archive) => {
      if (archive.professor) uniqueProfessors.add(archive.professor)
    })

    uploadFormProfessors.value = Array.from(uniqueProfessors)
      .sort()
      .map((professor) => ({
        name: professor,
        code: professor,
      }))
  } catch (error) {
    console.error('Error fetching professors for subject:', error)
    uploadFormProfessors.value = []
  }
}

const handleUpload = async () => {
  try {
    uploading.value = true

    const uploadFile = isPdfFile(form.value.file)
      ? await prepareAnonymousPdf(form.value.file)
      : form.value.file

    const formData = new FormData()
    formData.append('file', uploadFile)
    formData.append('subject', String(form.value.subject ?? '').trim())
    formData.append('category', form.value.category)
    formData.append('professor', String(form.value.professor ?? '').trim())
    formData.append('archive_type', form.value.type)
    formData.append('has_answers', form.value.hasAnswers)
    formData.append('filename', String(form.value.filename ?? '').trim())
    const year = new Date(form.value.academicYear).getFullYear()
    formData.append('academic_year', year)

    await archiveService.uploadArchive(formData)

    emit('update:modelValue', false)
    emit('upload-success')

    toast.add({
      severity: 'success',
      summary: '上傳成功',
      detail: '考古題已成功上傳',
      life: 3000,
    })
  } catch (error) {
    console.error('Upload error:', error)
    if (isUnauthorizedError(error)) {
      return
    }

    toast.add({
      severity: 'error',
      summary: '上傳失敗',
      detail: describeUploadError(error),
      life: error instanceof PdfPrepareError ? 8000 : 3000,
    })
  } finally {
    uploading.value = false
  }
}

const onFileSelect = (event) => {
  // FileUpload drops files that fail its own checks without telling the user,
  // so look at what was actually picked and explain why it cannot be used.
  const picked = event.originalEvent?.dataTransfer?.files ?? event.originalEvent?.target?.files
  const newFile = picked?.[0] ?? event.files?.[0]

  fileUpload.value?.clear?.()
  if (!newFile) return

  const problem = describeInvalidFile(newFile)
  if (problem) {
    toast.add({ severity: 'warn', summary: '無法使用此檔案', detail: problem, life: 4000 })
    return
  }

  form.value.file = null
  nextTick(() => {
    form.value.file = newFile
  })
}

function clearSelectedFile(removeFileCallback) {
  if (removeFileCallback) removeFileCallback(0)
  form.value.file = null
  if (fileUpload.value) {
    fileUpload.value.clear()
  }
}

function previewFile(file, title, academicYear, archiveType, professorName) {
  if (!file) return

  uploadPreviewLoading.value = true
  uploadPreviewError.value = false

  try {
    if (uploadPreviewUrl.value) {
      URL.revokeObjectURL(uploadPreviewUrl.value)
    }
    const fileUrl = URL.createObjectURL(new Blob([file], { type: 'application/pdf' }))
    previewMeta.value = {
      title: title || file.name || '',
      academicYear: academicYear ?? null,
      archiveType: archiveType || '',
      professorName: normalizeTextValue(professorName),
    }
    uploadPreviewUrl.value = fileUrl
    showUploadPreview.value = true

    trackEvent(EVENTS.PREVIEW_ARCHIVE, {
      context: 'upload-dialog',
      fileName: title || file.name,
      fileSize: file.size,
    })
  } catch (error) {
    console.error('Preview error:', error)
    uploadPreviewError.value = true
    toast.add({
      severity: 'error',
      summary: '預覽失敗',
      detail: '無法預覽檔案',
      life: 3000,
    })
  } finally {
    uploadPreviewLoading.value = false
  }
}

function previewUploadFile() {
  previewFile(
    form.value.file,
    form.value.file?.name || form.value.filename,
    form.value.academicYear,
    form.value.type,
    form.value.professor
  )
}

function batchStatusLabel(status) {
  const labels = {
    pending: '待上傳',
    uploading: '上傳中',
    success: '已完成',
    error: '失敗',
  }
  return labels[status] || status
}

function batchStatusClass(status) {
  const classes = {
    pending: 'bg-surface-200 text-700',
    uploading: 'bg-blue-100 text-blue-800',
    success: 'bg-green-100 text-green-800',
    error: 'bg-red-100 text-red-800',
  }
  return classes[status] || 'bg-surface-200 text-700'
}

const onBatchFilesSelect = (event) => {
  const picked =
    event.originalEvent?.dataTransfer?.files ?? event.originalEvent?.target?.files ?? event.files
  const fileList = Array.from(picked || [])
  batchFileUpload.value?.clear?.()
  if (fileList.length === 0) return

  const availableKeys = archiveTypeOptions.value.map((opt) => opt.value)
  const defaultProf = normalizeTextValue(form.value.professor)
  const invalidMessages = []
  let added = 0

  for (const file of fileList) {
    const problem = describeInvalidFile(file)
    if (problem) {
      invalidMessages.push(`${file.name}：${problem}`)
      continue
    }

    const isDup = batchItems.value.some(
      (item) =>
        item.file.name === file.name &&
        item.file.size === file.size &&
        item.file.lastModified === file.lastModified
    )
    if (isDup) continue

    const parsed = parseBatchArchiveFilename(file.name, availableKeys)
    batchItems.value.push({
      id: nextBatchItemId++,
      file,
      filename: parsed.filename,
      academicYear: parsed.academicYear ?? batchDefaultYear.value ?? null,
      type: batchDefaultType.value || parsed.type,
      professor: defaultProf,
      hasAnswers: parsed.hasAnswers,
      status: 'pending',
      error: '',
    })
    added++
  }

  if (invalidMessages.length > 0) {
    toast.add({
      severity: 'warn',
      summary: `已略過 ${invalidMessages.length} 個無法使用的檔案`,
      detail: invalidMessages.slice(0, 3).join('；'),
      life: 5000,
    })
  } else if (added === 0) {
    toast.add({
      severity: 'info',
      summary: '沒有新增檔案',
      detail: '選取的檔案已在待上傳清單中',
      life: 3000,
    })
  }
}

function removeBatchItem(id) {
  batchItems.value = batchItems.value.filter((item) => item.id !== id)
}

function clearBatchItems() {
  if (uploading.value) return
  batchItems.value = []
}

function applyBatchDefaults() {
  const defaultProf = normalizeTextValue(form.value.professor)
  batchItems.value.forEach((item) => {
    if (item.status === 'success') return
    if (defaultProf) item.professor = defaultProf
    if (isValidAcademicYear(Number(batchDefaultYear.value))) {
      item.academicYear = Number(batchDefaultYear.value)
    }
    if (batchDefaultType.value) {
      item.type = batchDefaultType.value
    }
  })
}

const handleBatchUpload = async () => {
  if (!canBatchUpload.value || uploading.value) return

  uploading.value = true
  let succeededThisRun = 0
  const subjectName = normalizeTextValue(form.value.subject)

  try {
    for (const item of batchItems.value) {
      if (item.status !== 'pending' && item.status !== 'error') continue

      item.status = 'uploading'
      item.error = ''

      try {
        const uploadFile = isPdfFile(item.file) ? await prepareAnonymousPdf(item.file) : item.file

        const formData = new FormData()
        formData.append('file', uploadFile)
        formData.append('subject', subjectName)
        formData.append('category', form.value.category)
        formData.append('professor', normalizeTextValue(item.professor))
        formData.append('archive_type', item.type)
        formData.append('has_answers', item.hasAnswers)
        formData.append('filename', normalizeTextValue(item.filename))
        formData.append('academic_year', Number(item.academicYear))

        await archiveService.uploadArchive(formData)
        item.status = 'success'
        succeededThisRun++
      } catch (error) {
        console.error('Batch upload error:', error)
        if (isUnauthorizedError(error)) {
          item.status = 'error'
          item.error = '登入已過期'
          break
        }
        item.status = 'error'
        item.error = describeUploadError(error)
      }
    }

    if (succeededThisRun > 0) {
      emit('upload-success')
    }

    const totalCount = batchItems.value.length
    const allSucceeded =
      totalCount > 0 && batchItems.value.every((item) => item.status === 'success')
    const failedCount = batchItems.value.filter((item) => item.status === 'error').length

    if (allSucceeded) {
      emit('update:modelValue', false)
      toast.add({
        severity: 'success',
        summary: '批量上傳完成',
        detail: `已成功上傳 ${totalCount} 個檔案`,
        life: 3000,
      })
    } else if (failedCount > 0) {
      toast.add({
        severity: 'warn',
        summary: '部分檔案上傳失敗',
        detail: `成功 ${succeededThisRun} 個，失敗 ${failedCount} 個，可修正後點擊「重試失敗項目」`,
        life: 5000,
      })
    }
  } finally {
    uploading.value = false
  }
}

function handleUploadPreviewError() {
  uploadPreviewError.value = true
}

function closeUploadPreview() {
  showUploadPreview.value = false
  if (uploadPreviewUrl.value) {
    URL.revokeObjectURL(uploadPreviewUrl.value)
    uploadPreviewUrl.value = ''
  }
  uploadPreviewError.value = false
}

const searchSubject = (event) => {
  const query = event?.query?.toLowerCase() || ''
  const subjects = props.coursesList[form.value.category] || []
  const filteredSubjects = subjects
    .map((course) => ({
      name: course.name,
      code: course.id,
    }))
    .filter((subject) => subject.name.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name))

  availableSubjects.value = filteredSubjects
}

const searchProfessor = (event) => {
  const query = event?.query?.toLowerCase() || ''
  const filteredProfessors = uploadFormProfessors.value
    .filter((professor) => professor.name.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name))

  availableProfessors.value = filteredProfessors
}

const onSubjectSelect = (event) => {
  form.value.subject = event.value.name
  form.value.subjectId = event.value.code
}

const onProfessorSelect = (event) => {
  if (event.value && typeof event.value === 'object') {
    form.value.professor = event.value.name
  }
}

watch(
  () => form.value.category,
  () => {
    form.value.subject = null
    form.value.subjectId = null
    form.value.professor = null
  }
)

watch(
  () => form.value.subject,
  (newSubject) => {
    form.value.professor = null
    if (newSubject) {
      fetchProfessorsForSubject(form.value.subjectId)
    } else {
      uploadFormProfessors.value = []
    }
  }
)

watch(
  () => form.value.professor,
  (newProf) => {
    if (uploadMode.value !== 'batch') return
    const profName = normalizeTextValue(newProf)
    if (!profName) return
    batchItems.value.forEach((item) => {
      if (item.status === 'pending' && !normalizeTextValue(item.professor)) {
        item.professor = profName
      }
    })
  }
)

watch(
  () => props.modelValue,
  (newValue, oldValue) => {
    if (newValue === true) {
      void fetchCategories()
      void fetchArchiveTypes()
    }
    if (oldValue === true && newValue === false) {
      resetForm()
    }
  }
)

function resetForm() {
  form.value = {
    category: null,
    subject: null,
    subjectId: null,
    professor: null,
    filename: '',
    type: null,
    hasAnswers: false,
    academicYear: null,
    file: null,
  }
  uploadStep.value = '1'
  uploadMode.value = 'single'
  isFilenameValid.value = false
  availableSubjects.value = []
  availableProfessors.value = []
  uploadFormProfessors.value = []
  batchItems.value = []
  batchDefaultYear.value = null
  batchDefaultType.value = null

  if (fileUpload.value) {
    fileUpload.value.clear()
  }
  if (batchFileUpload.value) {
    batchFileUpload.value.clear()
  }

  closeUploadPreview()
}
</script>

<style scoped>
.flex-wrap {
  flex-wrap: wrap;
}

.ellipsis {
  display: inline-block;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
}
</style>
