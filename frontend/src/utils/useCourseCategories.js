import { ref, computed } from 'vue'
import { courseService } from '../api'

export const DEFAULT_COURSE_CATEGORIES = [
  {
    key: 'freshman_fall',
    name: '大一上',
    tag: '大一上',
    icon: 'pi pi-fw pi-book',
    severity: 'info',
    sort_order: 1,
  },
  {
    key: 'freshman_spring',
    name: '大一下',
    tag: '大一下',
    icon: 'pi pi-fw pi-book',
    severity: 'info',
    sort_order: 2,
  },
  {
    key: 'sophomore_fall',
    name: '大二上',
    tag: '大二上',
    icon: 'pi pi-fw pi-book',
    severity: 'success',
    sort_order: 3,
  },
  {
    key: 'sophomore_spring',
    name: '大二下',
    tag: '大二下',
    icon: 'pi pi-fw pi-book',
    severity: 'success',
    sort_order: 4,
  },
  {
    key: 'junior_fall',
    name: '大三上',
    tag: '大三上',
    icon: 'pi pi-fw pi-book',
    severity: 'warning',
    sort_order: 5,
  },
  {
    key: 'junior_spring',
    name: '大三下',
    tag: '大三下',
    icon: 'pi pi-fw pi-book',
    severity: 'warning',
    sort_order: 6,
  },
  {
    key: 'senior_fall',
    name: '大四上',
    tag: '大四上',
    icon: 'pi pi-fw pi-book',
    severity: 'danger',
    sort_order: 7,
  },
  {
    key: 'senior_spring',
    name: '大四下',
    tag: '大四下',
    icon: 'pi pi-fw pi-book',
    severity: 'danger',
    sort_order: 8,
  },
  {
    key: 'graduate',
    name: '碩班',
    tag: '碩班',
    icon: 'pi pi-fw pi-graduation-cap',
    severity: 'contrast',
    sort_order: 9,
  },
  {
    key: 'elective',
    name: '選修',
    tag: '選修',
    icon: 'pi pi-fw pi-bookmark',
    severity: 'secondary',
    sort_order: 10,
  },
]

const categories = ref([...DEFAULT_COURSE_CATEGORIES])
const loaded = ref(false)
let inflight = null

export function useCourseCategories() {
  async function fetchCategories({ force = false } = {}) {
    if (typeof courseService?.listCategories !== 'function') {
      return categories.value
    }
    if (loaded.value && !force) {
      return categories.value
    }
    if (inflight && !force) {
      return inflight
    }

    inflight = (async () => {
      try {
        const res = await courseService.listCategories()
        if (Array.isArray(res?.data) && res.data.length > 0) {
          categories.value = res.data
          loaded.value = true
        }
      } catch {
        // Keep current/default categories on error so UI stays functional
      } finally {
        inflight = null
      }
      return categories.value
    })()

    return inflight
  }

  function setCategories(list) {
    if (Array.isArray(list)) {
      categories.value = list
      loaded.value = true
    }
  }

  const categoryOptions = computed(() =>
    categories.value.map((cat) => ({
      name: cat.name,
      value: cat.key,
    }))
  )

  const findCategory = (keyOrName) =>
    categories.value.find((cat) => cat.key === keyOrName || cat.name === keyOrName)

  const getCategoryName = (key) => findCategory(key)?.name || key
  const getCategoryTag = (keyOrName) => findCategory(keyOrName)?.tag || keyOrName
  const getCategoryIcon = (key) => findCategory(key)?.icon || 'pi pi-fw pi-book'
  const getCategorySeverity = (key) => findCategory(key)?.severity || 'secondary'

  return {
    categories,
    categoryOptions,
    fetchCategories,
    setCategories,
    getCategoryName,
    getCategoryTag,
    getCategoryIcon,
    getCategorySeverity,
  }
}
