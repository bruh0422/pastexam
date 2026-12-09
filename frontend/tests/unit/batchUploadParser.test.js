import { describe, it, expect } from 'vitest'
import { parseBatchArchiveFilename } from '@/utils/batchUploadParser'

describe('parseBatchArchiveFilename', () => {
  it('parses ROC year and midterm keywords', () => {
    expect(parseBatchArchiveFilename('112期中考.pdf')).toEqual({
      filename: '112期中考',
      academicYear: 2023,
      type: 'midterm',
      hasAnswers: false,
    })
  })

  it('parses Western year, final keyword, and answers flag', () => {
    expect(parseBatchArchiveFilename('2021_final_ans.pdf')).toEqual({
      filename: '2021_final_ans',
      academicYear: 2021,
      type: 'final',
      hasAnswers: true,
    })
  })

  it('does not treat 4-digit month/day numbers as ROC years', () => {
    expect(parseBatchArchiveFilename('1006雙周測驗.docx')).toEqual({
      filename: '1006雙周測驗',
      academicYear: null,
      type: 'quiz',
      hasAnswers: false,
    })
  })

  it('detects homework and material keywords', () => {
    expect(parseBatchArchiveFilename('HW2_作業詳解.zip')).toEqual({
      filename: 'HW2_作業詳解',
      academicYear: null,
      type: 'homework',
      hasAnswers: true,
    })

    expect(parseBatchArchiveFilename('Ch03_lecture_slides.pptx')).toEqual({
      filename: 'Ch03_lecture_slides',
      academicYear: null,
      type: 'material',
      hasAnswers: false,
    })
  })

  it('falls back to other or first available type when inferred type is missing', () => {
    expect(parseBatchArchiveFilename('HW1.pdf', ['midterm', 'final', 'other']).type).toBe('other')
    expect(parseBatchArchiveFilename('HW1.pdf', ['midterm', 'final']).type).toBe('midterm')
  })
})
