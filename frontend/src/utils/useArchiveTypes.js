import { ref, computed } from 'vue'
import { archiveService } from '../api'

export const DEFAULT_ARCHIVE_TYPES = [
  { key: 'midterm', name: '期中考', severity: 'secondary', sort_order: 1 },
  { key: 'final', name: '期末考', severity: 'secondary', sort_order: 2 },
  { key: 'quiz', name: '小考', severity: 'secondary', sort_order: 3 },
  { key: 'homework', name: '作業', severity: 'warning', sort_order: 4 },
  { key: 'material', name: '教材', severity: 'info', sort_order: 5 },
  { key: 'other', name: '其他', severity: 'secondary', sort_order: 6 },
]

const archiveTypes = ref([...DEFAULT_ARCHIVE_TYPES])
const loaded = ref(false)
let inflight = null

export function useArchiveTypes() {
  async function fetchArchiveTypes({ force = false } = {}) {
    if (typeof archiveService?.listTypes !== 'function') {
      return archiveTypes.value
    }
    if (loaded.value && !force) {
      return archiveTypes.value
    }
    if (inflight && !force) {
      return inflight
    }

    inflight = (async () => {
      try {
        const res = await archiveService.listTypes()
        if (Array.isArray(res?.data) && res.data.length > 0) {
          archiveTypes.value = res.data
          loaded.value = true
        }
      } catch {
        // Keep current/default types on error so UI remains usable
      } finally {
        inflight = null
      }
      return archiveTypes.value
    })()

    return inflight
  }

  function setArchiveTypes(list) {
    if (Array.isArray(list)) {
      archiveTypes.value = list
      loaded.value = true
    }
  }

  const archiveTypeOptions = computed(() =>
    archiveTypes.value.map((t) => ({ name: t.name, value: t.key }))
  )

  const archiveTypeConfig = computed(() => {
    const map = {}
    archiveTypes.value.forEach((t, idx) => {
      map[t.key] = {
        name: t.name,
        severity: t.severity || 'secondary',
        sort_order: t.sort_order ?? idx + 1,
      }
    })
    return map
  })

  function findArchiveType(value) {
    if (!value) return null
    const clean = String(value).trim().toLowerCase()
    return archiveTypes.value.find((t) => t.key === clean || t.name === value) || null
  }

  function getArchiveTypeName(value) {
    return findArchiveType(value)?.name || (value ? String(value).trim() : '')
  }

  function getArchiveTypeSeverity(value) {
    return findArchiveType(value)?.severity || 'secondary'
  }

  function getArchiveTypePriority(value) {
    const idx = archiveTypes.value.findIndex((t) => t.key === value)
    return idx >= 0 ? idx + 1 : archiveTypes.value.length + 1
  }

  return {
    archiveTypes,
    archiveTypeOptions,
    archiveTypeConfig,
    fetchArchiveTypes,
    setArchiveTypes,
    getArchiveTypeName,
    getArchiveTypeSeverity,
    getArchiveTypePriority,
  }
}
