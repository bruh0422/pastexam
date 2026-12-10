<template>
  <div class="h-full px-2 md:px-4 admin-container">
    <div class="card h-full flex flex-col">
      <Tabs :value="currentTab" class="flex-1" @update:value="handleTabChange">
        <TabList>
          <Tab value="0">課程管理</Tab>
          <Tab value="1">使用者管理</Tab>
          <Tab value="2">公告管理</Tab>
          <Tab value="3">速率限制</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="0">
            <div class="p-2 md:p-4">
              <div
                class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center mb-4 gap-3"
              >
                <div class="flex flex-column md:flex-row gap-3 w-full md:w-auto">
                  <div class="relative w-full md:w-auto">
                    <i class="pi pi-search search-icon"></i>
                    <InputText v-model="searchQuery" placeholder="搜尋課程" class="w-full pl-6" />
                  </div>
                  <Select
                    v-model="filterCategory"
                    :options="categoryOptions"
                    optionLabel="name"
                    optionValue="value"
                    placeholder="篩選分類"
                    showClear
                    class="w-full md:w-14rem"
                  />
                </div>
                <div class="flex flex-column md:flex-row gap-2 w-full md:w-auto">
                  <Button
                    label="管理課程類別"
                    icon="pi pi-tags"
                    severity="secondary"
                    outlined
                    @click="openCategoryManager"
                    class="w-full md:w-auto"
                  />
                  <Button
                    label="管理檔案類型"
                    icon="pi pi-folder-open"
                    severity="secondary"
                    outlined
                    @click="openArchiveTypeManager"
                    class="w-full md:w-auto"
                  />
                  <Button
                    label="新增課程"
                    icon="pi pi-plus"
                    severity="success"
                    @click="openCreateDialog"
                    class="w-full md:w-auto"
                  />
                </div>
              </div>

              <div v-if="coursesLoading" class="flex justify-content-center mt-4">
                <ProgressSpinner
                  class="app-progress-spinner"
                  :strokeWidth="8"
                  aria-label="載入中"
                />
              </div>
              <DataTable
                v-else
                :value="filteredCourses"
                paginator
                :rows="10"
                :rowsPerPageOptions="[5, 10, 15, 25, 50]"
                tableStyle="min-width: 50rem"
                scrollable
                scrollHeight="65vh"
                :multiSortMeta="courseSortMeta"
                sortMode="multiple"
                removableSort
              >
                <Column field="name" header="課程名稱" sortable style="width: 35%"></Column>
                <Column field="category" header="分類" sortable style="width: 25%">
                  <template #body="{ data }">
                    <Tag :severity="getCategorySeverity(data.category)" class="text-sm">
                      {{ getCategoryName(data.category) }}
                    </Tag>
                  </template>
                </Column>
                <Column header="操作" style="width: 18%">
                  <template #body="{ data }">
                    <div class="flex gap-2">
                      <Button
                        icon="pi pi-pencil"
                        severity="warning"
                        size="small"
                        @click="openEditDialog(data)"
                        label="編輯"
                      />
                      <Button
                        icon="pi pi-trash"
                        severity="danger"
                        size="small"
                        @click="confirmDeleteCourse(data)"
                        label="刪除"
                      />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>

          <TabPanel value="1">
            <div class="p-2 md:p-4">
              <div
                class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center mb-4 gap-3"
              >
                <div class="flex flex-column md:flex-row gap-3 w-full md:w-auto">
                  <div class="relative w-full md:w-auto">
                    <i class="pi pi-search search-icon"></i>
                    <InputText
                      v-model="userSearchQuery"
                      placeholder="搜尋使用者"
                      class="w-full pl-6"
                    />
                  </div>
                  <Select
                    v-model="filterUserType"
                    :options="userTypeFilterOptions"
                    optionLabel="name"
                    optionValue="value"
                    placeholder="篩選類型"
                    showClear
                    class="w-full md:w-14rem"
                  />
                  <Select
                    v-model="filterUserStatus"
                    :options="userStatusFilterOptions"
                    optionLabel="name"
                    optionValue="value"
                    aria-label="篩選狀態"
                    class="w-full md:w-10rem"
                  />
                </div>
                <Button
                  label="新增使用者"
                  icon="pi pi-plus"
                  severity="success"
                  @click="openCreateUserDialog"
                  class="w-full md:w-auto"
                />
              </div>

              <!-- Paging, sorting and search are done by the API -->
              <DataTable
                :value="users"
                lazy
                :loading="usersLoading"
                :totalRecords="usersTotal"
                :first="userFirst"
                paginator
                :rows="userRows"
                :rowsPerPageOptions="[5, 10, 15, 25, 50]"
                tableStyle="min-width: 50rem"
                scrollable
                scrollHeight="65vh"
                :multiSortMeta="userSortMeta"
                sortMode="multiple"
                removableSort
                @page="onUserPage"
                @sort="onUserSort"
              >
                <Column field="name" header="使用者名稱" sortable style="width: 15%"></Column>
                <Column field="email" header="電子郵件" sortable style="width: 20%"></Column>
                <Column field="is_admin" header="管理員權限" sortable style="width: 15%">
                  <template #body="{ data }">
                    <Tag :severity="data.is_admin ? 'success' : 'secondary'" class="text-sm">
                      {{ data.is_admin ? '是' : '否' }}
                    </Tag>
                  </template>
                </Column>
                <Column field="is_local" header="帳號類型" sortable style="width: 15%">
                  <template #body="{ data }">
                    <Tag :severity="data.is_local ? 'info' : 'warning'" class="text-sm">
                      {{ data.is_local ? '本地帳號' : 'OAuth 帳號' }}
                    </Tag>
                  </template>
                </Column>
                <Column field="last_login" header="最近登入" sortable style="width: 15%">
                  <template #body="{ data }">
                    <span v-if="data.last_login" class="text-sm">
                      {{ formatDateTime(data.last_login) }}
                    </span>
                    <span v-else class="text-sm text-500"> 從未登入 </span>
                  </template>
                </Column>
                <Column header="操作" style="width: 20%">
                  <template #body="{ data }">
                    <div v-if="data.suspended_at" class="flex align-items-center gap-2">
                      <Tag severity="danger" class="text-sm">已停權</Tag>
                      <Button
                        icon="pi pi-replay"
                        severity="success"
                        size="small"
                        @click="confirmRestoreUser(data)"
                        label="恢復"
                      />
                    </div>
                    <div v-else class="flex gap-2">
                      <Button
                        icon="pi pi-pencil"
                        severity="warning"
                        size="small"
                        @click="openEditUserDialog(data)"
                        label="編輯"
                      />
                      <Button
                        icon="pi pi-ban"
                        severity="danger"
                        size="small"
                        @click="confirmDeleteUser(data)"
                        label="停權"
                        :disabled="data.id === currentUserId"
                      />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>

          <TabPanel value="2">
            <div class="p-2 md:p-4">
              <div
                class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center mb-4 gap-3"
              >
                <div class="flex flex-column md:flex-row gap-3 w-full md:w-auto">
                  <div class="relative w-full md:w-auto">
                    <i class="pi pi-search search-icon"></i>
                    <InputText
                      v-model="notificationSearchQuery"
                      placeholder="搜尋公告"
                      class="w-full pl-6"
                    />
                  </div>
                  <Select
                    v-model="notificationSeverityFilter"
                    :options="notificationSeverityFilterOptions"
                    optionLabel="label"
                    optionValue="value"
                    placeholder="篩選重要程度"
                    showClear
                    class="w-full md:w-14rem"
                  />
                </div>
                <Button
                  label="新增公告"
                  icon="pi pi-plus"
                  severity="success"
                  @click="openNotificationCreateDialog"
                  class="w-full md:w-auto"
                />
              </div>

              <div v-if="notificationsLoading" class="flex justify-content-center mt-4">
                <ProgressSpinner
                  class="app-progress-spinner"
                  :strokeWidth="8"
                  aria-label="載入中"
                />
              </div>
              <DataTable
                v-else
                :value="filteredNotifications"
                paginator
                :rows="10"
                :rowsPerPageOptions="[5, 10, 15, 25, 50]"
                tableStyle="min-width: 50rem"
                scrollable
                scrollHeight="65vh"
                sortMode="multiple"
                :multiSortMeta="notificationSortMeta"
                removableSort
              >
                <Column field="title" header="標題" sortable style="width: 26%"></Column>
                <Column field="severity" header="重要程度" sortable style="width: 12%">
                  <template #body="{ data }">
                    <Tag :severity="getNotificationSeverity(data.severity)">
                      {{ getNotificationSeverityLabel(data.severity) }}
                    </Tag>
                  </template>
                </Column>
                <Column
                  field="is_active"
                  sortField="is_active"
                  header="啟用中"
                  sortable
                  style="width: 12%"
                >
                  <template #body="{ data }">
                    <Tag :severity="data.is_active ? 'success' : 'secondary'">
                      {{ data.is_active ? '啟用中' : '已停用' }}
                    </Tag>
                  </template>
                </Column>
                <Column header="生效中" sortField="effectiveOrder" sortable style="width: 12%">
                  <template #body="{ data }">
                    <Tag :severity="isNotificationEffective(data) ? 'success' : 'secondary'">
                      {{ isNotificationEffective(data) ? '生效中' : '未生效' }}
                    </Tag>
                  </template>
                </Column>
                <Column
                  field="updated_at"
                  sortField="updated_at"
                  header="最近更新"
                  sortable
                  style="width: 18%"
                >
                  <template #body="{ data }">
                    <span class="text-sm text-700">
                      {{ formatNotificationDate(data.updated_at || data.created_at) }}
                    </span>
                  </template>
                </Column>
                <Column header="操作" style="width: 20%">
                  <template #body="{ data }">
                    <div class="flex gap-2">
                      <Button
                        icon="pi pi-pencil"
                        severity="warning"
                        size="small"
                        @click="openNotificationEditDialog(data)"
                        label="編輯"
                      />
                      <Button
                        icon="pi pi-trash"
                        severity="danger"
                        size="small"
                        @click="confirmDeleteNotification(data)"
                        label="刪除"
                      />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>

          <TabPanel value="3">
            <div class="p-2 md:p-4">
              <div
                class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center mb-4 gap-3"
              >
                <div>
                  <h3 class="m-0 text-lg font-semibold">速率限制設定</h3>
                  <p class="m-0 mt-1 text-sm text-500">
                    調整各項 API 的請求上限與時間視窗，儲存後立即生效。
                  </p>
                </div>
                <Button
                  label="重設為預設值"
                  icon="pi pi-refresh"
                  severity="secondary"
                  outlined
                  :loading="rateLimitsResetting"
                  :disabled="rateLimitsLoading"
                  @click="handleResetRateLimits"
                />
              </div>

              <div v-if="rateLimitsLoading" class="flex justify-content-center mt-4">
                <ProgressSpinner
                  class="app-progress-spinner"
                  :strokeWidth="8"
                  aria-label="載入中"
                />
              </div>

              <div v-else class="flex flex-column gap-3">
                <div
                  v-for="item in rateLimits"
                  :key="item.key"
                  class="p-4 border-1 border-round surface-card flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-4"
                >
                  <div class="flex-1 min-w-0">
                    <div class="font-semibold text-base">{{ item.label }}</div>
                    <div class="text-sm text-500 mt-1">{{ item.description }}</div>
                  </div>

                  <div class="flex flex-wrap align-items-end gap-3">
                    <div class="flex flex-column gap-1">
                      <label class="text-xs text-500">上限次數</label>
                      <input
                        v-model.number="item.max_requests"
                        type="number"
                        min="1"
                        max="10000"
                        class="p-inputtext p-component w-28"
                      />
                    </div>

                    <div class="flex flex-column gap-1">
                      <label class="text-xs text-500">
                        時間視窗（{{ formatWindowDuration(item.window_seconds) }}）
                      </label>
                      <input
                        v-model.number="item.window_seconds"
                        type="number"
                        min="10"
                        max="86400"
                        class="p-inputtext p-component w-28"
                      />
                    </div>

                    <div class="flex align-items-center gap-2 pb-2">
                      <Checkbox
                        v-model="item.admin_exempt"
                        :binary="true"
                        :disabled="item.key === 'login'"
                        :inputId="`rate-exempt-${item.key}`"
                      />
                      <label :for="`rate-exempt-${item.key}`" class="text-sm">
                        管理員不受限制
                      </label>
                    </div>

                    <Button
                      label="儲存"
                      icon="pi pi-save"
                      size="small"
                      severity="success"
                      :loading="Boolean(rateLimitSaving[item.key])"
                      @click="saveRateLimit(item)"
                    />
                  </div>
                </div>
              </div>
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>

      <Dialog
        :visible="showCourseDialog"
        @update:visible="showCourseDialog = $event"
        :modal="true"
        :draggable="false"
        :closeOnEscape="false"
        :header="editingCourse ? '編輯課程' : '新增課程'"
        :style="{ width: '450px', maxWidth: '90vw' }"
        :autoFocus="false"
      >
        <div class="flex flex-column gap-4">
          <div class="flex flex-column gap-2">
            <label>課程名稱</label>
            <InputText
              v-model="courseForm.name"
              placeholder="輸入課程名稱"
              class="w-full"
              :class="{ 'p-invalid': courseFormErrors.name }"
            />
            <small v-if="courseFormErrors.name" class="p-error">
              {{ courseFormErrors.name }}
            </small>
          </div>

          <div class="flex flex-column gap-2">
            <label>分類</label>
            <Select
              v-model="courseForm.category"
              :options="categoryOptions"
              optionLabel="name"
              optionValue="value"
              placeholder="選擇分類"
              class="w-full"
              :class="{ 'p-invalid': courseFormErrors.category }"
            />
            <small v-if="courseFormErrors.category" class="p-error">
              {{ courseFormErrors.category }}
            </small>
          </div>
        </div>

        <div class="flex pt-6 justify-end gap-2.5">
          <Button label="取消" icon="pi pi-times" severity="secondary" @click="closeCourseDialog" />
          <Button
            :label="editingCourse ? '更新' : '新增'"
            :icon="editingCourse ? 'pi pi-check' : 'pi pi-plus'"
            severity="success"
            @click="saveCourse"
            :loading="saveLoading"
          />
        </div>
      </Dialog>

      <Dialog
        :visible="showUserDialog"
        @update:visible="showUserDialog = $event"
        :modal="true"
        :draggable="false"
        :closeOnEscape="false"
        :header="editingUser ? '編輯使用者' : '新增使用者'"
        :style="{ width: '450px', maxWidth: '90vw' }"
        :autoFocus="false"
      >
        <div class="flex flex-column gap-4">
          <div class="flex flex-column gap-2">
            <label>使用者名稱</label>
            <InputText
              v-model="userForm.name"
              placeholder="輸入使用者名稱"
              class="w-full"
              :class="{ 'p-invalid': userFormErrors.name }"
            />
            <small v-if="userFormErrors.name" class="p-error">
              {{ userFormErrors.name }}
            </small>
          </div>

          <div class="flex flex-column gap-2">
            <label>電子郵件</label>
            <InputText
              v-model="userForm.email"
              placeholder="輸入電子郵件"
              class="w-full"
              :class="{ 'p-invalid': userFormErrors.email }"
            />
            <small v-if="userFormErrors.email" class="p-error">
              {{ userFormErrors.email }}
            </small>
          </div>

          <div v-if="!editingUser" class="flex flex-column gap-2">
            <label>密碼</label>
            <Password
              v-model="userForm.password"
              placeholder="輸入密碼"
              class="w-full"
              inputClass="w-full"
              :class="{ 'p-invalid': userFormErrors.password }"
              toggleMask
              :feedback="false"
            />
            <small v-if="userFormErrors.password" class="p-error">
              {{ userFormErrors.password }}
            </small>
          </div>

          <div class="flex align-items-center gap-2">
            <Checkbox v-model="userForm.is_admin" :binary="true" />
            <label>管理員權限</label>
          </div>
        </div>

        <div class="flex pt-6 justify-end gap-2.5">
          <Button label="取消" icon="pi pi-times" severity="secondary" @click="closeUserDialog" />
          <Button
            :label="editingUser ? '更新' : '新增'"
            :icon="editingUser ? 'pi pi-check' : 'pi pi-plus'"
            severity="success"
            @click="saveUser"
            :loading="userSaveLoading"
          />
        </div>
      </Dialog>

      <Dialog
        :visible="showNotificationDialog"
        @update:visible="showNotificationDialog = $event"
        :modal="true"
        :draggable="false"
        :closeOnEscape="false"
        :header="editingNotification ? '編輯公告' : '新增公告'"
        :style="{ width: '540px', maxWidth: '92vw' }"
        :autoFocus="false"
      >
        <div class="flex flex-column gap-4">
          <div class="flex flex-column gap-2">
            <label>標題</label>
            <InputText
              v-model="notificationForm.title"
              placeholder="輸入公告標題"
              class="w-full"
              :class="{ 'p-invalid': notificationFormErrors.title }"
            />
            <small v-if="notificationFormErrors.title" class="p-error">
              {{ notificationFormErrors.title }}
            </small>
          </div>

          <div class="flex flex-column md:flex-row gap-3">
            <div class="flex-1 flex flex-column gap-2">
              <label>重要程度</label>
              <Select
                v-model="notificationForm.severity"
                :options="notificationSeverityOptions"
                optionLabel="label"
                optionValue="value"
                placeholder="選擇重要程度"
                class="w-full"
              />
            </div>
            <div class="flex align-items-center gap-2 mt-3 md:mt-5">
              <ToggleSwitch v-model="notificationForm.is_active" />
              <label class="m-0 font-medium">啟用公告</label>
            </div>
          </div>

          <div class="flex flex-column gap-2">
            <label>內容</label>
            <Textarea
              v-model="notificationForm.body"
              rows="6"
              autoResize
              class="w-full"
              placeholder="輸入公告內容"
              :class="{ 'p-invalid': notificationFormErrors.body }"
            />
            <small v-if="notificationFormErrors.body" class="p-error">
              {{ notificationFormErrors.body }}
            </small>
          </div>

          <div class="flex flex-column gap-3">
            <div class="flex flex-column gap-2">
              <label>生效時間 (選填)</label>
              <DatePicker
                v-model="notificationForm.starts_at"
                showTime
                hourFormat="24"
                :showIcon="true"
                placeholder="選擇生效時間"
                class="w-full"
              />
            </div>
            <div class="flex flex-column gap-2">
              <label>結束時間 (選填)</label>
              <DatePicker
                v-model="notificationForm.ends_at"
                showTime
                hourFormat="24"
                :showIcon="true"
                placeholder="選擇結束時間"
                class="w-full"
                :class="{ 'p-invalid': notificationFormErrors.ends_at }"
              />
              <small v-if="notificationFormErrors.ends_at" class="p-error">
                {{ notificationFormErrors.ends_at }}
              </small>
            </div>
          </div>
        </div>

        <div class="flex pt-6 justify-end gap-2.5">
          <Button
            label="取消"
            icon="pi pi-times"
            severity="secondary"
            @click="closeNotificationDialog"
          />
          <Button
            :label="editingNotification ? '更新' : '新增'"
            :icon="editingNotification ? 'pi pi-check' : 'pi pi-plus'"
            severity="success"
            @click="saveNotification"
            :loading="notificationSaveLoading"
          />
        </div>
      </Dialog>

      <Dialog
        :visible="showCategoryManagerDialog"
        @update:visible="showCategoryManagerDialog = $event"
        :modal="true"
        :draggable="false"
        header="管理課程類別"
        :style="{ width: '760px', maxWidth: '95vw' }"
        :autoFocus="false"
      >
        <div class="flex justify-content-between align-items-center mb-3 gap-2">
          <span class="text-sm" style="color: var(--text-secondary)">
            可拖曳左側圖示調整顯示順序，或新增／編輯課程分類（例如：大一上、大一下、碩班課、選修課）
          </span>
          <Button
            label="新增類別"
            icon="pi pi-plus"
            severity="success"
            size="small"
            @click="openCreateCategoryDialog"
          />
        </div>

        <DataTable
          :value="categories"
          :loading="categoriesLoading || categoriesReordering"
          dataKey="key"
          @row-reorder="onCategoryRowReorder"
          tableStyle="min-width: 34rem"
        >
          <Column rowReorder headerStyle="width: 3rem" :reorderableColumn="false" />
          <Column field="sort_order" header="排序" style="width: 4rem" />
          <Column field="name" header="類別名稱" />
          <Column header="標籤預覽" style="width: 7rem">
            <template #body="{ data }">
              <Tag :severity="data.severity || 'secondary'">{{ data.tag }}</Tag>
            </template>
          </Column>
          <Column field="key" header="識別碼" />
          <Column header="操作" style="width: 10rem">
            <template #body="{ data }">
              <div class="flex gap-2">
                <Button
                  icon="pi pi-pencil"
                  severity="warning"
                  size="small"
                  @click="openEditCategoryDialog(data)"
                  aria-label="編輯類別"
                />
                <Button
                  icon="pi pi-trash"
                  severity="danger"
                  size="small"
                  @click="confirmDeleteCategory(data)"
                  aria-label="刪除類別"
                />
              </div>
            </template>
          </Column>
        </DataTable>
      </Dialog>

      <Dialog
        :visible="showCategoryFormDialog"
        @update:visible="showCategoryFormDialog = $event"
        :modal="true"
        :draggable="false"
        :closeOnEscape="false"
        :header="editingCategory ? '編輯課程類別' : '新增課程類別'"
        :style="{ width: '450px', maxWidth: '90vw' }"
        :autoFocus="false"
      >
        <div class="flex flex-column gap-4">
          <div class="flex flex-column gap-2">
            <label>類別名稱</label>
            <InputText
              v-model="categoryForm.name"
              placeholder="例如：大一上、選修課"
              class="w-full"
              :class="{ 'p-invalid': categoryFormErrors.name }"
            />
            <small v-if="categoryFormErrors.name" class="p-error">
              {{ categoryFormErrors.name }}
            </small>
          </div>

          <div class="flex flex-column gap-2">
            <label>簡稱標籤</label>
            <InputText
              v-model="categoryForm.tag"
              placeholder="例如：大一上（留空則與類別名稱相同）"
              class="w-full"
            />
          </div>

          <div v-if="!editingCategory" class="flex flex-column gap-2">
            <label>識別碼（選填，英文小寫）</label>
            <InputText
              v-model="categoryForm.key"
              placeholder="例如：freshman_fall（留空自動產生）"
              class="w-full"
              :class="{ 'p-invalid': categoryFormErrors.key }"
            />
            <small v-if="categoryFormErrors.key" class="p-error">
              {{ categoryFormErrors.key }}
            </small>
          </div>

          <div class="flex flex-column gap-2">
            <label>標籤顏色</label>
            <Select
              v-model="categoryForm.severity"
              :options="categorySeverityOptions"
              optionLabel="label"
              optionValue="value"
              class="w-full"
            />
          </div>

          <div class="flex flex-column gap-2">
            <label>排序（數字越小越前面）</label>
            <InputText v-model="categoryForm.sort_order" type="number" class="w-full" />
          </div>
        </div>

        <div class="flex pt-6 justify-end gap-2.5">
          <Button
            label="取消"
            icon="pi pi-times"
            severity="secondary"
            @click="closeCategoryFormDialog"
          />
          <Button
            :label="editingCategory ? '更新' : '新增'"
            :icon="editingCategory ? 'pi pi-check' : 'pi pi-plus'"
            severity="success"
            @click="saveCategory"
            :loading="categorySaveLoading"
          />
        </div>
      </Dialog>

      <Dialog
        :visible="showArchiveTypeManagerDialog"
        @update:visible="showArchiveTypeManagerDialog = $event"
        :modal="true"
        :draggable="false"
        header="管理檔案類型"
        :style="{ width: '760px', maxWidth: '95vw' }"
        :autoFocus="false"
      >
        <div class="flex justify-content-between align-items-center mb-3 gap-2">
          <span class="text-sm" style="color: var(--text-secondary)">
            可拖曳左側圖示調整排序，或新增／編輯考試與資料類型（例如：期中考、作業、教材）
          </span>
          <Button
            label="新增類型"
            icon="pi pi-plus"
            severity="success"
            size="small"
            @click="openCreateArchiveTypeDialog"
          />
        </div>

        <DataTable
          :value="archiveTypes"
          :loading="archiveTypesLoading || archiveTypesReordering"
          dataKey="key"
          @row-reorder="onArchiveTypeRowReorder"
          tableStyle="min-width: 34rem"
        >
          <Column rowReorder headerStyle="width: 3rem" :reorderableColumn="false" />
          <Column field="sort_order" header="排序" style="width: 4rem" />
          <Column field="name" header="類型名稱" />
          <Column header="標籤預覽" style="width: 7rem">
            <template #body="{ data }">
              <Tag :severity="data.severity || 'secondary'">{{ data.name }}</Tag>
            </template>
          </Column>
          <Column field="key" header="識別碼" />
          <Column header="操作" style="width: 10rem">
            <template #body="{ data }">
              <div class="flex gap-2">
                <Button
                  icon="pi pi-pencil"
                  severity="warning"
                  size="small"
                  @click="openEditArchiveTypeDialog(data)"
                  aria-label="編輯類型"
                />
                <Button
                  icon="pi pi-trash"
                  severity="danger"
                  size="small"
                  @click="confirmDeleteArchiveType(data)"
                  aria-label="刪除類型"
                />
              </div>
            </template>
          </Column>
        </DataTable>
      </Dialog>

      <Dialog
        :visible="showArchiveTypeFormDialog"
        @update:visible="showArchiveTypeFormDialog = $event"
        :modal="true"
        :draggable="false"
        :closeOnEscape="false"
        :header="editingArchiveType ? '編輯檔案類型' : '新增檔案類型'"
        :style="{ width: '450px', maxWidth: '90vw' }"
        :autoFocus="false"
      >
        <div class="flex flex-column gap-4">
          <div class="flex flex-column gap-2">
            <label>類型名稱</label>
            <InputText
              v-model="archiveTypeForm.name"
              placeholder="例如：作業、上機考、實驗報告"
              class="w-full"
              :class="{ 'p-invalid': archiveTypeFormErrors.name }"
            />
            <small v-if="archiveTypeFormErrors.name" class="p-error">
              {{ archiveTypeFormErrors.name }}
            </small>
          </div>

          <div v-if="!editingArchiveType" class="flex flex-column gap-2">
            <label>識別碼（選填，英文小寫）</label>
            <InputText
              v-model="archiveTypeForm.key"
              placeholder="例如：lab_exam（留空自動產生）"
              class="w-full"
              :class="{ 'p-invalid': archiveTypeFormErrors.key }"
            />
            <small v-if="archiveTypeFormErrors.key" class="p-error">
              {{ archiveTypeFormErrors.key }}
            </small>
          </div>

          <div class="flex flex-column gap-2">
            <label>標籤顏色</label>
            <Select
              v-model="archiveTypeForm.severity"
              :options="categorySeverityOptions"
              optionLabel="label"
              optionValue="value"
              class="w-full"
            />
          </div>

          <div class="flex flex-column gap-2">
            <label>排序（數字越小越前面）</label>
            <InputText v-model="archiveTypeForm.sort_order" type="number" class="w-full" />
          </div>
        </div>

        <div class="flex pt-6 justify-end gap-2.5">
          <Button
            label="取消"
            icon="pi pi-times"
            severity="secondary"
            @click="closeArchiveTypeFormDialog"
          />
          <Button
            :label="editingArchiveType ? '更新' : '新增'"
            :icon="editingArchiveType ? 'pi pi-check' : 'pi pi-plus'"
            severity="success"
            @click="saveArchiveType"
            :loading="archiveTypeSaveLoading"
          />
        </div>
      </Dialog>
    </div>
  </div>
</template>

<script setup>
defineOptions({
  name: 'AdminView',
})

import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { getCurrentUser } from '../utils/auth'
import { isUnauthorizedError } from '../utils/http'
import { formatRelativeTime } from '../utils/time'
import {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  reorderCategories,
  getArchiveTypes,
  createArchiveType,
  updateArchiveType,
  deleteArchiveType,
  reorderArchiveTypes,
  getCourses,
  createCourse,
  updateCourse,
  deleteCourse,
  getUsers,
  createUser,
  updateUser,
  deleteUser,
  restoreUser,
  getRateLimits,
  updateRateLimit,
  resetRateLimits,
  notificationService,
} from '../api'
import { useCourseCategories } from '../utils/useCourseCategories'
import { useArchiveTypes } from '../utils/useArchiveTypes'
import { trackEvent, EVENTS } from '../utils/analytics'
import { STORAGE_KEYS, getLocalItem, setLocalItem } from '../utils/storage'

const confirm = useConfirm()
const toast = useToast()

const courses = ref([])
const coursesLoading = ref(false)
const searchQuery = ref('')
const filterCategory = ref(null)

const courseSortMeta = ref([
  { field: 'category', order: 1 },
  { field: 'name', order: 1 },
])

const showCourseDialog = ref(false)
const editingCourse = ref(null)
const saveLoading = ref(false)

const courseForm = ref({
  name: '',
  category: '',
})

const courseFormErrors = ref({})
const users = ref([])
const usersTotal = ref(0)
const usersLoading = ref(false)
const userSearchQuery = ref('')
const filterUserType = ref(null)
const filterUserStatus = ref('active')
const userFirst = ref(0)
const userRows = ref(10)
let userRequestSeq = 0
let userSearchTimer = null

const userSortMeta = ref([
  { field: 'is_admin', order: -1 },
  { field: 'name', order: 1 },
])

const showUserDialog = ref(false)
const editingUser = ref(null)
const userSaveLoading = ref(false)

const userForm = ref({
  name: '',
  email: '',
  password: '',
  is_admin: false,
})

const userFormErrors = ref({})

const notifications = ref([])
const notificationsLoading = ref(false)
const notificationSearchQuery = ref('')
const notificationSeverityFilter = ref(null)

const notificationSortMeta = ref([
  { field: 'is_active', order: -1 },
  { field: 'effectiveOrder', order: -1 },
  { field: 'updated_at', order: -1 },
])

const notificationSeverityOptions = [
  { label: '一般', value: 'info' },
  { label: '重要', value: 'danger' },
]

const notificationSeverityFilterOptions = notificationSeverityOptions

const showNotificationDialog = ref(false)
const editingNotification = ref(null)
const notificationSaveLoading = ref(false)
const notificationForm = ref({
  title: '',
  body: '',
  severity: 'info',
  is_active: true,
  starts_at: null,
  ends_at: null,
})
const notificationFormErrors = ref({})

const currentUserId = computed(() => getCurrentUser()?.id)

const TAB_STORAGE_KEY = STORAGE_KEYS.local.ADMIN_CURRENT_TAB

const getInitialTab = () => {
  try {
    const savedTab = getLocalItem(TAB_STORAGE_KEY)
    if (savedTab && ['0', '1', '2', '3'].includes(savedTab)) {
      return savedTab
    }
  } catch (e) {
    console.error('Failed to load tab from storage:', e)
  }
  return '0'
}

const currentTab = ref(getInitialTab())

const { categories, categoryOptions, setCategories, getCategoryName, getCategorySeverity } =
  useCourseCategories()
const { archiveTypes, setArchiveTypes } = useArchiveTypes()

const showCategoryManagerDialog = ref(false)
const categoriesLoading = ref(false)
const categoriesReordering = ref(false)
const showCategoryFormDialog = ref(false)
const editingCategory = ref(null)
const categorySaveLoading = ref(false)
const categoryForm = ref({
  key: '',
  name: '',
  tag: '',
  severity: 'secondary',
  sort_order: '1',
})
const categoryFormErrors = ref({})

const showArchiveTypeManagerDialog = ref(false)
const archiveTypesLoading = ref(false)
const archiveTypesReordering = ref(false)
const showArchiveTypeFormDialog = ref(false)
const editingArchiveType = ref(null)
const archiveTypeSaveLoading = ref(false)
const archiveTypeForm = ref({
  key: '',
  name: '',
  severity: 'secondary',
  sort_order: '1',
})
const archiveTypeFormErrors = ref({})

const categorySeverityOptions = [
  { label: '藍（info）', value: 'info' },
  { label: '綠（success）', value: 'success' },
  { label: '黃（warning）', value: 'warning' },
  { label: '紅（danger）', value: 'danger' },
  { label: '對比（contrast）', value: 'contrast' },
  { label: '灰（secondary）', value: 'secondary' },
]

const userTypeFilterOptions = [
  { name: '管理員', value: true },
  { name: '一般使用者', value: false },
]

const userStatusFilterOptions = [
  { name: '正常', value: 'active' },
  { name: '已停權', value: 'suspended' },
  { name: '全部', value: 'all' },
]

const getNotificationSeverity = (severity) => {
  const map = {
    info: 'info',
    success: 'success',
    warning: 'warning',
    danger: 'danger',
  }
  return map[severity] || 'secondary'
}

const getNotificationSeverityLabel = (severity) => {
  const map = {
    info: '一般',
    success: '成功',
    warning: '提醒',
    danger: '重要',
  }
  return map[severity] || '未知'
}

const isNotificationEffective = (notification) => {
  if (!notification || !notification.is_active) {
    return false
  }

  const now = new Date()

  if (notification.starts_at) {
    const startsAt = new Date(notification.starts_at)
    if (!Number.isNaN(startsAt.getTime()) && startsAt > now) {
      return false
    }
  }

  if (notification.ends_at) {
    const endsAt = new Date(notification.ends_at)
    if (!Number.isNaN(endsAt.getTime()) && endsAt < now) {
      return false
    }
  }

  return true
}

const formatNotificationDate = (value) => {
  return formatRelativeTime(value)
}

const resetNotificationForm = () => {
  notificationForm.value = {
    title: '',
    body: '',
    severity: 'info',
    is_active: true,
    starts_at: null,
    ends_at: null,
  }
  notificationFormErrors.value = {}
  editingNotification.value = null
}

const toDate = (value) => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const filteredCourses = computed(() => {
  let filtered = courses.value

  if (searchQuery.value) {
    const query = searchQuery.value.toLowerCase()
    filtered = filtered.filter((course) => course.name.toLowerCase().includes(query))
  }

  if (filterCategory.value) {
    filtered = filtered.filter((course) => course.category === filterCategory.value)
  }

  return filtered
})

const filteredNotifications = computed(() => {
  let filtered = notifications.value

  if (notificationSearchQuery.value) {
    const query = notificationSearchQuery.value.toLowerCase()
    filtered = filtered.filter(
      (notification) =>
        notification.title.toLowerCase().includes(query) ||
        notification.body.toLowerCase().includes(query)
    )
  }

  if (notificationSeverityFilter.value) {
    filtered = filtered.filter(
      (notification) => notification.severity === notificationSeverityFilter.value
    )
  }

  return filtered.map((notification) => {
    const effectiveOrder = isNotificationEffective(notification) ? 1 : 0
    return {
      ...notification,
      effectiveOrder,
    }
  })
})

const loadCategories = async () => {
  if (typeof getCategories !== 'function') return
  categoriesLoading.value = true
  try {
    const response = await getCategories()
    if (Array.isArray(response?.data)) {
      setCategories(response.data)
    }
  } catch (error) {
    console.error('載入課程類別失敗:', error)
  } finally {
    categoriesLoading.value = false
  }
}

const loadArchiveTypes = async () => {
  if (typeof getArchiveTypes !== 'function') return
  archiveTypesLoading.value = true
  try {
    const response = await getArchiveTypes()
    if (Array.isArray(response?.data)) {
      setArchiveTypes(response.data)
    }
  } catch (error) {
    console.error('載入檔案類型失敗:', error)
  } finally {
    archiveTypesLoading.value = false
  }
}

const openArchiveTypeManager = async () => {
  showArchiveTypeManagerDialog.value = true
  await loadArchiveTypes()
}

const onArchiveTypeRowReorder = async (event) => {
  const reordered = Array.isArray(event?.value) ? event.value : null
  if (!reordered || reordered.length === 0) return

  const previous = [...archiveTypes.value]
  setArchiveTypes(
    reordered.map((type, index) => ({
      ...type,
      sort_order: index + 1,
    }))
  )

  if (typeof reorderArchiveTypes !== 'function') return
  archiveTypesReordering.value = true
  try {
    const response = await reorderArchiveTypes(reordered.map((type) => type.key))
    if (Array.isArray(response?.data)) {
      setArchiveTypes(response.data)
    }
    toast.add({
      severity: 'success',
      summary: '成功',
      detail: '檔案類型排序已更新',
      life: 2000,
    })
  } catch (error) {
    console.error('更新檔案類型排序失敗:', error)
    setArchiveTypes(previous)
    if (isUnauthorizedError(error)) return
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '檔案類型排序更新失敗',
      life: 3000,
    })
  } finally {
    archiveTypesReordering.value = false
  }
}

const openCreateArchiveTypeDialog = () => {
  editingArchiveType.value = null
  const nextOrder =
    archiveTypes.value.reduce((max, t) => Math.max(max, Number(t.sort_order) || 0), 0) + 1
  archiveTypeForm.value = {
    key: '',
    name: '',
    severity: 'secondary',
    sort_order: String(nextOrder),
  }
  archiveTypeFormErrors.value = {}
  showArchiveTypeFormDialog.value = true
}

const openEditArchiveTypeDialog = (item) => {
  editingArchiveType.value = item
  archiveTypeForm.value = {
    key: item.key,
    name: item.name,
    severity: item.severity || 'secondary',
    sort_order: String(item.sort_order ?? 0),
  }
  archiveTypeFormErrors.value = {}
  showArchiveTypeFormDialog.value = true
}

const closeArchiveTypeFormDialog = () => {
  showArchiveTypeFormDialog.value = false
  editingArchiveType.value = null
  archiveTypeFormErrors.value = {}
}

const saveArchiveType = async () => {
  const errors = {}
  const cleanName = (archiveTypeForm.value.name || '').trim()
  const cleanKey = (archiveTypeForm.value.key || '').trim().toLowerCase()
  if (!cleanName) errors.name = '請輸入類型名稱'
  if (!editingArchiveType.value && cleanKey && !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(cleanKey)) {
    errors.key = '識別碼僅限小寫英文、數字、底線與連字號'
  }
  archiveTypeFormErrors.value = errors
  if (Object.keys(errors).length > 0) return

  archiveTypeSaveLoading.value = true
  try {
    const payload = {
      name: cleanName,
      severity: archiveTypeForm.value.severity || 'secondary',
      sort_order: Number(archiveTypeForm.value.sort_order) || 0,
    }
    if (editingArchiveType.value) {
      await updateArchiveType(editingArchiveType.value.key, payload)
      toast.add({ severity: 'success', summary: '成功', detail: '檔案類型更新成功', life: 3000 })
    } else {
      if (cleanKey) payload.key = cleanKey
      await createArchiveType(payload)
      toast.add({ severity: 'success', summary: '成功', detail: '檔案類型新增成功', life: 3000 })
    }
    closeArchiveTypeFormDialog()
    await loadArchiveTypes()
  } catch (error) {
    console.error('儲存檔案類型失敗:', error)
    if (isUnauthorizedError(error)) return
    const detail = error?.response?.data?.detail
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail:
        typeof detail === 'string' && detail.includes('exists')
          ? '類型名稱或識別碼已存在'
          : '儲存檔案類型失敗',
      life: 3000,
    })
  } finally {
    archiveTypeSaveLoading.value = false
  }
}

const confirmDeleteArchiveType = (item) => {
  confirm.require({
    message: `確定要刪除檔案類型「${item.name}」嗎？`,
    header: '刪除確認',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    rejectLabel: '取消',
    acceptLabel: '刪除',
    accept: async () => {
      try {
        await deleteArchiveType(item.key)
        toast.add({ severity: 'success', summary: '成功', detail: '檔案類型刪除成功', life: 3000 })
        await loadArchiveTypes()
      } catch (error) {
        console.error('刪除檔案類型失敗:', error)
        if (isUnauthorizedError(error)) return
        const detail = error?.response?.data?.detail || ''
        toast.add({
          severity: 'error',
          summary: '無法刪除',
          detail: detail.includes('still has archives')
            ? '此類型底下仍有檔案，請先修改或移除相關檔案'
            : '刪除檔案類型失敗',
          life: 4000,
        })
      }
    },
  })
}

const openCategoryManager = async () => {
  showCategoryManagerDialog.value = true
  await loadCategories()
}

const onCategoryRowReorder = async (event) => {
  const reordered = Array.isArray(event?.value) ? event.value : null
  if (!reordered || reordered.length === 0) return

  const previous = [...categories.value]
  setCategories(
    reordered.map((category, index) => ({
      ...category,
      sort_order: index + 1,
    }))
  )

  if (typeof reorderCategories !== 'function') return
  categoriesReordering.value = true
  try {
    const response = await reorderCategories(reordered.map((category) => category.key))
    if (Array.isArray(response?.data)) {
      setCategories(response.data)
    }
    toast.add({
      severity: 'success',
      summary: '成功',
      detail: '課程類別排序已更新',
      life: 2000,
    })
  } catch (error) {
    console.error('更新課程類別排序失敗:', error)
    setCategories(previous)
    if (isUnauthorizedError(error)) return
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '課程類別排序更新失敗',
      life: 3000,
    })
  } finally {
    categoriesReordering.value = false
  }
}

const openCreateCategoryDialog = () => {
  editingCategory.value = null
  const nextOrder =
    categories.value.reduce((max, c) => Math.max(max, Number(c.sort_order) || 0), 0) + 1
  categoryForm.value = {
    key: '',
    name: '',
    tag: '',
    severity: 'secondary',
    sort_order: String(nextOrder),
  }
  categoryFormErrors.value = {}
  showCategoryFormDialog.value = true
}

const openEditCategoryDialog = (category) => {
  editingCategory.value = category
  categoryForm.value = {
    key: category.key,
    name: category.name,
    tag: category.tag,
    severity: category.severity || 'secondary',
    sort_order: String(category.sort_order ?? 0),
  }
  categoryFormErrors.value = {}
  showCategoryFormDialog.value = true
}

const closeCategoryFormDialog = () => {
  showCategoryFormDialog.value = false
  editingCategory.value = null
  categoryFormErrors.value = {}
}

const saveCategory = async () => {
  const errors = {}
  const cleanName = (categoryForm.value.name || '').trim()
  const cleanKey = (categoryForm.value.key || '').trim().toLowerCase()
  if (!cleanName) errors.name = '請輸入類別名稱'
  if (!editingCategory.value && cleanKey && !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(cleanKey)) {
    errors.key = '識別碼僅限小寫英文、數字、底線與連字號'
  }
  categoryFormErrors.value = errors
  if (Object.keys(errors).length > 0) return

  categorySaveLoading.value = true
  try {
    const payload = {
      name: cleanName,
      tag: (categoryForm.value.tag || '').trim() || cleanName,
      severity: categoryForm.value.severity || 'secondary',
      sort_order: Number(categoryForm.value.sort_order) || 0,
    }
    if (editingCategory.value) {
      await updateCategory(editingCategory.value.key, payload)
      toast.add({ severity: 'success', summary: '成功', detail: '課程類別更新成功', life: 3000 })
    } else {
      if (cleanKey) payload.key = cleanKey
      await createCategory(payload)
      toast.add({ severity: 'success', summary: '成功', detail: '課程類別新增成功', life: 3000 })
    }
    closeCategoryFormDialog()
    await loadCategories()
  } catch (error) {
    console.error('儲存課程類別失敗:', error)
    if (isUnauthorizedError(error)) return
    const detail = error?.response?.data?.detail
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail:
        typeof detail === 'string' && detail.includes('exists')
          ? '類別名稱或識別碼已存在'
          : '儲存課程類別失敗',
      life: 3000,
    })
  } finally {
    categorySaveLoading.value = false
  }
}

const confirmDeleteCategory = (category) => {
  confirm.require({
    message: `確定要刪除課程類別「${category.name}」嗎？`,
    header: '刪除確認',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    rejectLabel: '取消',
    acceptLabel: '刪除',
    accept: async () => {
      try {
        await deleteCategory(category.key)
        toast.add({ severity: 'success', summary: '成功', detail: '課程類別刪除成功', life: 3000 })
        await loadCategories()
      } catch (error) {
        console.error('刪除課程類別失敗:', error)
        if (isUnauthorizedError(error)) return
        const detail = error?.response?.data?.detail || ''
        toast.add({
          severity: 'error',
          summary: '無法刪除',
          detail: detail.includes('still has courses')
            ? '此類別底下仍有課程，請先移除或轉移課程'
            : '刪除課程類別失敗',
          life: 4000,
        })
      }
    },
  })
}

const loadCourses = async () => {
  coursesLoading.value = true
  try {
    const [response] = await Promise.all([getCourses(), loadCategories(), loadArchiveTypes()])
    courses.value = response.data
  } catch (error) {
    console.error('載入課程失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '載入課程失敗',
      life: 3000,
    })
  } finally {
    coursesLoading.value = false
  }
}

const toUserSortParam = (meta) =>
  (meta || []).map(({ field, order }) => (order === -1 ? `-${field}` : field)).join(',')

const loadUsers = async () => {
  // Ignore responses that arrive after a newer request was made
  const requestId = ++userRequestSeq
  usersLoading.value = true
  try {
    const params = {
      page: Math.floor(userFirst.value / userRows.value) + 1,
      page_size: userRows.value,
      sort: toUserSortParam(userSortMeta.value),
    }
    const search = userSearchQuery.value.trim()
    if (search) params.search = search
    if (filterUserType.value !== null) params.is_admin = filterUserType.value
    params.status = filterUserStatus.value

    const response = await getUsers(params)
    if (requestId !== userRequestSeq) return
    users.value = response.data.items
    usersTotal.value = response.data.total
  } catch (error) {
    console.error('載入使用者失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '載入使用者失敗',
      life: 3000,
    })
  } finally {
    if (requestId === userRequestSeq) usersLoading.value = false
  }
}

const onUserPage = (event) => {
  userFirst.value = event.first
  userRows.value = event.rows
  loadUsers()
}

const onUserSort = (event) => {
  userSortMeta.value = event.multiSortMeta ?? []
  userFirst.value = 0
  loadUsers()
}

const reloadUsersFromFirstPage = () => {
  userFirst.value = 0
  loadUsers()
}

watch(userSearchQuery, () => {
  clearTimeout(userSearchTimer)
  userSearchTimer = setTimeout(reloadUsersFromFirstPage, 300)
})

watch([filterUserType, filterUserStatus], reloadUsersFromFirstPage)

onBeforeUnmount(() => clearTimeout(userSearchTimer))

const loadNotifications = async () => {
  notificationsLoading.value = true
  try {
    const { data } = await notificationService.getAllAdmin()
    notifications.value = Array.isArray(data) ? data : []
  } catch (error) {
    console.error('載入公告失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '載入公告失敗',
      life: 3000,
    })
  } finally {
    notificationsLoading.value = false
  }
}

const openCreateDialog = () => {
  courseForm.value = {
    name: '',
    category: '',
  }
  courseFormErrors.value = {}
  editingCourse.value = null
  showCourseDialog.value = true
  trackEvent(EVENTS.CREATE_COURSE, { action: 'open-dialog' })
}

const openEditDialog = (course) => {
  courseForm.value = {
    name: course.name,
    category: course.category,
  }
  courseFormErrors.value = {}
  editingCourse.value = course
  showCourseDialog.value = true
  trackEvent(EVENTS.UPDATE_COURSE, { action: 'open-dialog', courseName: course.name })
}

const closeCourseDialog = () => {
  showCourseDialog.value = false
  courseForm.value = {
    name: '',
    category: '',
  }
  courseFormErrors.value = {}
  editingCourse.value = null
}

const validateCourseForm = () => {
  const errors = {}

  if (!courseForm.value.name.trim()) {
    errors.name = '課程名稱是必填欄位'
  }

  if (!courseForm.value.category) {
    errors.category = '分類是必填欄位'
  }

  courseFormErrors.value = errors
  return Object.keys(errors).length === 0
}

const saveCourse = async () => {
  if (!validateCourseForm()) return

  saveLoading.value = true
  try {
    if (editingCourse.value) {
      await updateCourse(editingCourse.value.id, courseForm.value)
      trackEvent(EVENTS.UPDATE_COURSE, {
        action: 'submit',
        courseName: courseForm.value.name,
        category: courseForm.value.category,
      })
      toast.add({
        severity: 'success',
        summary: '成功',
        detail: '課程更新成功',
        life: 3000,
      })
    } else {
      await createCourse(courseForm.value)
      trackEvent(EVENTS.CREATE_COURSE, {
        action: 'submit',
        courseName: courseForm.value.name,
        category: courseForm.value.category,
      })
      toast.add({
        severity: 'success',
        summary: '成功',
        detail: '課程新增成功',
        life: 3000,
      })
    }
    closeCourseDialog()
    await loadCourses()
  } catch (error) {
    console.error('儲存課程失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: editingCourse.value ? '課程更新失敗' : '課程新增失敗',
      life: 3000,
    })
  } finally {
    saveLoading.value = false
  }
}

const confirmDeleteCourse = (course) => {
  confirm.require({
    message: `確定要刪除課程「${course.name}」嗎？此課程底下的所有考古題也會一併刪除，且無法從後台復原。`,
    header: '刪除確認',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    rejectLabel: '取消',
    acceptLabel: '刪除',
    accept: () => deleteCourseAction(course),
  })
}

const deleteCourseAction = async (course) => {
  try {
    const response = await deleteCourse(course.id)
    trackEvent(EVENTS.DELETE_COURSE, {
      courseName: course.name,
      category: course.category,
    })
    const deletedArchives = response?.data?.deleted_archives
    toast.add({
      severity: 'success',
      summary: '成功',
      detail:
        typeof deletedArchives === 'number'
          ? `課程已刪除，連同 ${deletedArchives} 份考古題`
          : '課程刪除成功',
      life: 3000,
    })
    await loadCourses()
  } catch (error) {
    console.error('刪除課程失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '課程刪除失敗',
      life: 3000,
    })
  }
}

const openCreateUserDialog = () => {
  userForm.value = {
    name: '',
    email: '',
    password: '',
    is_admin: false,
  }
  userFormErrors.value = {}
  editingUser.value = null
  showUserDialog.value = true
  trackEvent(EVENTS.CREATE_USER, { action: 'open-dialog' })
}

const openEditUserDialog = (user) => {
  userForm.value = {
    name: user.name,
    email: user.email,
    password: '',
    is_admin: user.is_admin,
  }
  userFormErrors.value = {}
  editingUser.value = user
  showUserDialog.value = true
  trackEvent(EVENTS.UPDATE_USER, { action: 'open-dialog' })
}

const closeUserDialog = () => {
  showUserDialog.value = false
  userForm.value = {
    name: '',
    email: '',
    password: '',
    is_admin: false,
  }
  userFormErrors.value = {}
  editingUser.value = null
}

const validateUserForm = () => {
  const errors = {}

  if (!userForm.value.name.trim()) {
    errors.name = '使用者名稱是必填欄位'
  }

  if (!userForm.value.email.trim()) {
    errors.email = '電子郵件是必填欄位'
  } else if (!/\S+@\S+\.\S+/.test(userForm.value.email)) {
    errors.email = '電子郵件格式不正確'
  }

  if (!editingUser.value && !userForm.value.password.trim()) {
    errors.password = '密碼是必填欄位'
  }

  userFormErrors.value = errors
  return Object.keys(errors).length === 0
}

const saveUser = async () => {
  if (!validateUserForm()) return

  userSaveLoading.value = true
  try {
    if (editingUser.value) {
      const updateData = {
        name: userForm.value.name,
        email: userForm.value.email,
        is_admin: userForm.value.is_admin,
      }
      if (userForm.value.password.trim()) {
        updateData.password = userForm.value.password
      }
      await updateUser(editingUser.value.id, updateData)
      trackEvent(EVENTS.UPDATE_USER, {
        action: 'submit',
        isAdmin: userForm.value.is_admin,
      })
      toast.add({
        severity: 'success',
        summary: '成功',
        detail: '使用者更新成功',
        life: 3000,
      })
    } else {
      await createUser(userForm.value)
      trackEvent(EVENTS.CREATE_USER, {
        action: 'submit',
        isAdmin: userForm.value.is_admin,
      })
      toast.add({
        severity: 'success',
        summary: '成功',
        detail: '使用者新增成功',
        life: 3000,
      })
    }
    closeUserDialog()
    await loadUsers()
  } catch (error) {
    console.error('儲存使用者失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: editingUser.value ? '使用者更新失敗' : '使用者新增失敗',
      life: 3000,
    })
  } finally {
    userSaveLoading.value = false
  }
}

const confirmDeleteUser = (user) => {
  confirm.require({
    message: `確定要停權使用者「${user.name}」嗎？停權後將無法登入，管理員權限也會被移除；之後可在「已停權」中恢復。`,
    header: '停權確認',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    rejectLabel: '取消',
    acceptLabel: '停權',
    accept: () => deleteUserAction(user),
  })
}

const deleteUserAction = async (user) => {
  try {
    await deleteUser(user.id)
    trackEvent(EVENTS.DELETE_USER, {
      isAdmin: user.is_admin,
    })
    toast.add({
      severity: 'success',
      summary: '成功',
      detail: '使用者已停權',
      life: 3000,
    })
    await loadUsers()
  } catch (error) {
    console.error('停權使用者失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '使用者停權失敗',
      life: 3000,
    })
  }
}

const confirmRestoreUser = (user) => {
  confirm.require({
    message: `確定要恢復使用者「${user.name}」嗎？恢復後為一般使用者，如需管理員權限請另外設定。`,
    header: '恢復確認',
    icon: 'pi pi-replay',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-success',
    rejectLabel: '取消',
    acceptLabel: '恢復',
    accept: () => restoreUserAction(user),
  })
}

const restoreUserAction = async (user) => {
  try {
    await restoreUser(user.id)
    toast.add({
      severity: 'success',
      summary: '成功',
      detail: '使用者已恢復',
      life: 3000,
    })
    await loadUsers()
  } catch (error) {
    console.error('恢復使用者失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '使用者恢復失敗',
      life: 3000,
    })
  }
}

const openNotificationCreateDialog = () => {
  resetNotificationForm()
  showNotificationDialog.value = true
  trackEvent(EVENTS.CREATE_NOTIFICATION, { action: 'open-dialog' })
}

const openNotificationEditDialog = (notification) => {
  notificationForm.value = {
    title: notification.title,
    body: notification.body,
    severity: notification.severity,
    is_active: notification.is_active,
    starts_at: toDate(notification.starts_at),
    ends_at: toDate(notification.ends_at),
  }
  notificationFormErrors.value = {}
  editingNotification.value = notification
  showNotificationDialog.value = true
  trackEvent(EVENTS.UPDATE_NOTIFICATION, {
    action: 'open-dialog',
    notificationId: notification.id,
  })
}

const closeNotificationDialog = () => {
  showNotificationDialog.value = false
  resetNotificationForm()
}

const validateNotificationForm = () => {
  const errors = {}

  if (!notificationForm.value.title.trim()) {
    errors.title = '公告標題是必填欄位'
  }

  if (!notificationForm.value.body.trim()) {
    errors.body = '公告內容是必填欄位'
  }

  if (notificationForm.value.starts_at && notificationForm.value.ends_at) {
    if (notificationForm.value.ends_at.getTime() < notificationForm.value.starts_at.getTime()) {
      errors.ends_at = '結束時間需晚於生效時間'
    }
  }

  notificationFormErrors.value = errors
  return Object.keys(errors).length === 0
}

const saveNotification = async () => {
  if (!validateNotificationForm()) {
    return
  }

  notificationSaveLoading.value = true
  const payload = {
    title: notificationForm.value.title.trim(),
    body: notificationForm.value.body.trim(),
    severity: notificationForm.value.severity,
    is_active: notificationForm.value.is_active,
    starts_at: notificationForm.value.starts_at
      ? notificationForm.value.starts_at.toISOString()
      : null,
    ends_at: notificationForm.value.ends_at ? notificationForm.value.ends_at.toISOString() : null,
  }

  try {
    if (editingNotification.value) {
      await notificationService.update(editingNotification.value.id, payload)
      trackEvent(EVENTS.UPDATE_NOTIFICATION, {
        action: 'submit',
        notificationId: editingNotification.value.id,
      })
      toast.add({
        severity: 'success',
        summary: '成功',
        detail: '公告更新成功',
        life: 3000,
      })
    } else {
      await notificationService.create(payload)
      trackEvent(EVENTS.CREATE_NOTIFICATION, { action: 'submit' })
      toast.add({
        severity: 'success',
        summary: '成功',
        detail: '公告新增成功',
        life: 3000,
      })
    }
    closeNotificationDialog()
    await loadNotifications()
  } catch (error) {
    console.error('儲存公告失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: editingNotification.value ? '公告更新失敗' : '公告新增失敗',
      life: 3000,
    })
  } finally {
    notificationSaveLoading.value = false
  }
}

const confirmDeleteNotification = (notification) => {
  confirm.require({
    message: `確定要刪除公告「${notification.title}」嗎？`,
    header: '刪除確認',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    rejectLabel: '取消',
    acceptLabel: '刪除',
    accept: () => deleteNotificationAction(notification),
  })
}

const deleteNotificationAction = async (notification) => {
  try {
    await notificationService.remove(notification.id)
    trackEvent(EVENTS.DELETE_NOTIFICATION, { notificationId: notification.id })
    toast.add({
      severity: 'success',
      summary: '成功',
      detail: '公告刪除成功',
      life: 3000,
    })
    await loadNotifications()
  } catch (error) {
    console.error('刪除公告失敗:', error)
    if (isUnauthorizedError(error)) {
      return
    }
    toast.add({
      severity: 'error',
      summary: '錯誤',
      detail: '公告刪除失敗',
      life: 3000,
    })
  }
}

const formatDateTime = (dateString) => {
  if (!dateString) return '從未登入'
  return formatRelativeTime(dateString)
}

// Persist the current tab in localStorage
const saveTabToStorage = (tabValue) => {
  try {
    setLocalItem(TAB_STORAGE_KEY, tabValue)
  } catch (e) {
    console.error('Failed to save tab to storage:', e)
  }
}

const rateLimits = ref([])
const rateLimitsLoading = ref(false)
const rateLimitsResetting = ref(false)
const rateLimitSaving = ref({})

const formatWindowDuration = (seconds) => {
  const sec = Number(seconds)
  if (!Number.isFinite(sec) || sec <= 0) return '0 秒'
  if (sec % 3600 === 0) return `${sec / 3600} 小時`
  if (sec % 60 === 0) return `${sec / 60} 分鐘`
  return `${sec} 秒`
}

const loadRateLimits = async () => {
  rateLimitsLoading.value = true
  try {
    const response = await getRateLimits()
    rateLimits.value = Array.isArray(response?.data) ? response.data : []
  } catch (error) {
    console.error('Error loading rate limits:', error)
    toast.add({
      severity: 'error',
      summary: '載入失敗',
      detail: '無法載入速率限制設定',
      life: 3000,
    })
  } finally {
    rateLimitsLoading.value = false
  }
}

const saveRateLimit = async (item) => {
  const maxRequests = Number(item.max_requests)
  const windowSeconds = Number(item.window_seconds)
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 10000) {
    toast.add({
      severity: 'warn',
      summary: '格式錯誤',
      detail: '上限次數需為 1 到 10000 的整數',
      life: 3000,
    })
    return
  }
  if (!Number.isInteger(windowSeconds) || windowSeconds < 10 || windowSeconds > 86400) {
    toast.add({
      severity: 'warn',
      summary: '格式錯誤',
      detail: '時間視窗需為 10 到 86400 秒的整數',
      life: 3000,
    })
    return
  }

  rateLimitSaving.value = { ...rateLimitSaving.value, [item.key]: true }
  try {
    const response = await updateRateLimit(item.key, {
      max_requests: maxRequests,
      window_seconds: windowSeconds,
      admin_exempt: item.key === 'login' ? false : Boolean(item.admin_exempt),
    })
    if (response?.data) {
      Object.assign(item, response.data)
    }
    toast.add({
      severity: 'success',
      summary: '已更新',
      detail: `已更新「${item.label}」的速率限制`,
      life: 2500,
    })
  } catch (error) {
    console.error('Error updating rate limit:', error)
    toast.add({
      severity: 'error',
      summary: '儲存失敗',
      detail: error?.response?.data?.detail || '無法更新速率限制',
      life: 3000,
    })
  } finally {
    rateLimitSaving.value = { ...rateLimitSaving.value, [item.key]: false }
  }
}

const handleResetRateLimits = async () => {
  rateLimitsResetting.value = true
  try {
    const response = await resetRateLimits()
    rateLimits.value = Array.isArray(response?.data) ? response.data : []
    toast.add({
      severity: 'success',
      summary: '已重設',
      detail: '已恢復為預設速率限制',
      life: 2500,
    })
  } catch (error) {
    console.error('Error resetting rate limits:', error)
    toast.add({
      severity: 'error',
      summary: '重設失敗',
      detail: '無法重設速率限制',
      life: 3000,
    })
  } finally {
    rateLimitsResetting.value = false
  }
}

const loadTabData = async (value) => {
  const tab = String(value)

  if (tab === '0') {
    await loadCourses()
    return
  }

  if (tab === '1') {
    await loadUsers()
    return
  }

  if (tab === '2') {
    await loadNotifications()
    return
  }

  if (tab === '3') {
    await loadRateLimits()
  }
}

const handleTabChange = (value) => {
  const tabValue = String(value)
  currentTab.value = tabValue
  saveTabToStorage(tabValue)

  const tabNames = {
    0: 'courses',
    1: 'users',
    2: 'notifications',
    3: 'rate_limits',
  }

  trackEvent(EVENTS.SWITCH_TAB, {
    tab: tabNames[tabValue] || tabValue,
  })
}

watch(
  currentTab,
  async (value) => {
    await loadTabData(value)
  },
  { immediate: true }
)
</script>

<style scoped>
.admin-container {
  background: var(--p-tabs-tabpanel-background);
}

.card {
  background-color: var(--bg-primary);
}

:deep(.p-tabs) {
  background: var(--p-tabs-tabpanel-background);
}

:deep(.p-tabview-header) {
  background: var(--bg-primary);
}

:deep(.p-tabview-content) {
  background: var(--bg-primary);
  padding: 0;
}

:deep(.p-datatable) {
  background: var(--bg-primary);
}

:deep(.p-datatable-thead > tr > th) {
  background: var(--bg-primary);
  border-color: var(--border-color);
}

:deep(.p-datatable-tbody > tr > td) {
  background: var(--bg-primary);
  border-color: var(--border-color);
}

:deep(.p-dialog) {
  background: var(--bg-primary);
}

:deep(.p-dialog-header) {
  background: var(--bg-primary);
  border-color: var(--border-color);
}

:deep(.p-dialog-content) {
  background: var(--bg-primary);
}

.search-icon {
  position: absolute;
  left: 1rem;
  top: 50%;
  margin-top: -0.5rem;
}

.relative {
  position: relative;
}

.search-container {
  display: flex;
  gap: 1rem;
  align-items: center;
  flex-wrap: wrap;
}

/* Mobile responsive adjustments */
@media (max-width: 768px) {
  :deep(.p-dialog .p-dialog-content) {
    font-size: 0.875rem;
  }

  :deep(.p-dialog .p-dialog-header) {
    font-size: 1rem;
  }

  :deep(.p-dialog label) {
    font-size: 0.875rem;
  }

  :deep(.p-dialog .p-inputtext) {
    font-size: 0.875rem;
  }

  :deep(.p-dialog .p-button) {
    font-size: 0.875rem;
    padding: 0.5rem 0.75rem;
  }

  :deep(.p-dialog .p-dropdown-label),
  :deep(.p-dialog .p-password-input) {
    font-size: 0.875rem;
  }

  :deep(.p-dialog .p-checkbox-label) {
    font-size: 0.875rem;
  }

  /* Table adjustments for mobile */
  :deep(.p-datatable) {
    font-size: 0.875rem;
    overflow-x: auto;
  }

  :deep(.p-datatable-table) {
    min-width: 600px;
    width: 100%;
  }

  :deep(.p-datatable .p-datatable-thead > tr > th),
  :deep(.p-datatable .p-datatable-tbody > tr > td) {
    white-space: nowrap;
  }

  :deep(.p-datatable .p-button) {
    white-space: nowrap;
  }

  :deep(.p-paginator) {
    font-size: 0.875rem;
  }
}

/* Desktop table overflow handling */
@media (min-width: 769px) {
  :deep(.p-datatable) {
    overflow-x: auto;
  }

  :deep(.p-datatable-table) {
    min-width: 800px;
    width: 100%;
  }

  :deep(.p-datatable .p-datatable-thead > tr > th),
  :deep(.p-datatable .p-datatable-tbody > tr > td) {
    white-space: nowrap;
  }

  :deep(.p-datatable .p-button) {
    white-space: nowrap;
  }

  /* Ensure buttons don't wrap on desktop */
  :deep(.p-datatable .flex.gap-2) {
    flex-wrap: nowrap;
    gap: 0.5rem;
  }
}
</style>
