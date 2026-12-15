import { describe, it, expect } from 'vitest'
import { LATEST_TIME, isTime } from '@/utils/times.js'

describe('isTime', () => {
  it('takes a whole number of ms from 1970 to the end of the year 9999', () => {
    expect(isTime(0)).toBe(true)
    expect(isTime(Date.UTC(2026, 11, 15))).toBe(true)
    expect(isTime(LATEST_TIME)).toBe(true)
    expect(new Date(LATEST_TIME).toISOString()).toBe('9999-12-31T23:59:59.999Z')
  })

  it('takes no other value, as a row from another device may hold one', () => {
    for (const value of [
      LATEST_TIME + 1,
      1e15,
      8.64e15,
      1e300,
      -1,
      1.5,
      NaN,
      Infinity,
      '1',
      null,
    ]) {
      expect(isTime(value)).toBe(false)
    }
  })
})
