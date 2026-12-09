/**
 * Parse a filename into initial archive metadata for batch uploads.
 * Infers display name, academic year (Western or ROC), archive type, and answer flag.
 */
export function parseBatchArchiveFilename(rawFilename, availableTypeKeys = []) {
  const base = String(rawFilename || '')
    .replace(/\.[^/.]+$/, '')
    .trim()
  const filename = (base || 'archive').slice(0, 100)
  const currentYear = new Date().getFullYear()

  let academicYear = null
  const westernMatch = base.match(/(?:^|[^0-9])(20\d{2})(?:[^0-9]|$)/)
  if (westernMatch) {
    const candidate = Number(westernMatch[1])
    if (candidate >= 2000 && candidate <= currentYear) {
      academicYear = candidate
    }
  }

  if (academicYear === null) {
    const rocMatch = base.match(/(?:^|[^0-9])(9\d|1\d{2})(?:[^0-9]|$)/)
    if (rocMatch) {
      const candidate = Number(rocMatch[1]) + 1911
      if (candidate >= 2000 && candidate <= currentYear) {
        academicYear = candidate
      }
    }
  }

  let inferredType = 'other'
  if (/期中|midterm|(?<![a-z])mid\d*(?![a-z])/i.test(base)) {
    inferredType = 'midterm'
  } else if (/期末|final/i.test(base)) {
    inferredType = 'final'
  } else if (/小考|測驗|quiz/i.test(base)) {
    inferredType = 'quiz'
  } else if (/作業|習題|homework|(?<![a-z])(hw|lab)\d*(?![a-z])/i.test(base)) {
    inferredType = 'homework'
  } else if (/簡報|講義|教材|投影片|slide|lecture|note|筆記|(?<![a-z])ch\d+/i.test(base)) {
    inferredType = 'material'
  }

  let type = inferredType
  if (Array.isArray(availableTypeKeys) && availableTypeKeys.length > 0) {
    if (!availableTypeKeys.includes(type)) {
      type = availableTypeKeys.includes('other') ? 'other' : availableTypeKeys[0]
    }
  }

  const hasAnswers = /解答|詳解|參考答案|(?<![a-z])(ans|sol|solution)s?(?![a-z])/i.test(base)

  return {
    filename,
    academicYear,
    type,
    hasAnswers,
  }
}
