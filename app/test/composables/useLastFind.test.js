import { describe, expect, it } from 'vitest'
import { clearLastFind, useLastFind } from '@/composables/useLastFind.js'

describe('useLastFind', () => {
  it('is one search, whoever asks for it', () => {
    const one = useLastFind()
    const other = useLastFind()
    one.query.value = 'ferry'
    one.wholeWord.value = true
    expect(other.query.value).toBe('ferry')
    expect(other.wholeWord.value).toBe(true)
  })

  it('is forgotten for the next test', () => {
    const { query, matchCase, wholeWord, replacement } = useLastFind()
    query.value = 'ferry'
    matchCase.value = true
    wholeWord.value = true
    replacement.value = 'boat'
    clearLastFind()
    expect([query.value, matchCase.value, wholeWord.value, replacement.value]).toEqual([
      '',
      false,
      false,
      '',
    ])
  })
})
