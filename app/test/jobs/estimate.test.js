import { describe, it, expect } from 'vitest'
import { conversionTokens, costOf, formatCost, tokenCount, tokensIn } from '@/jobs/estimate.js'
import { STRUCTURE_CHARS } from '@/jobs/sections.js'

describe('what a conversion comes to', () => {
  it('takes a token for four characters', () => {
    expect(tokensIn(40_000)).toBe(10_000)
  })

  it('reads the text twice, once numbered, and writes it back a little longer', () => {
    // 10,000 tokens of text: the requests, the request for the headings.
    expect(conversionTokens(40_000)).toEqual({ read: 22_000, written: 10_500 })
  })

  it('counts what the model thinks with what it writes', () => {
    expect(conversionTokens(40_000, true)).toEqual({ read: 22_000, written: 19_500 })
  })

  it('reads only the lines that could be headings of a text too long to number whole', () => {
    const chars = STRUCTURE_CHARS + 4
    const text = tokensIn(chars)

    expect(conversionTokens(STRUCTURE_CHARS).read).toBe(Math.round(tokensIn(STRUCTURE_CHARS) * 2.2))
    expect(conversionTokens(chars).read).toBe(Math.round(text * 1.25))
  })

  it('comes to nothing for no text', () => {
    expect(conversionTokens(0, true)).toEqual({ read: 0, written: 0 })
  })
})

describe('what tokens cost', () => {
  it('prices what is read and what is written apart', () => {
    // $3 and $15 a million.
    const pricing = { prompt: 3e-6, completion: 15e-6 }

    expect(costOf({ read: 1_000_000, written: 0 }, pricing)).toBeCloseTo(3)
    expect(costOf({ read: 0, written: 1_000_000 }, pricing)).toBeCloseTo(15)
    expect(costOf({ read: 200_000, written: 100_000 }, pricing)).toBeCloseTo(2.1)
  })

  it('costs nothing on a free model', () => {
    expect(costOf({ read: 200_000, written: 100_000 }, { prompt: 0, completion: 0 })).toBe(0)
  })
})

describe('how an estimate is said', () => {
  it('rounds a count of tokens as an estimate should be', () => {
    expect(tokenCount(812)).toBe('800')
    expect(tokenCount(9_981)).toBe('10k')
    expect(tokenCount(12)).toBe('100')
    expect(tokenCount(12_400)).toBe('12k')
    expect(tokenCount(1_520_000)).toBe('1.5M')
    expect(tokenCount(2_000_000)).toBe('2M')
  })

  it('gives a cost to two figures at most', () => {
    expect(formatCost(0.4237)).toBe('~$0.42')
    expect(formatCost(0.0437)).toBe('~$0.04')
    expect(formatCost(4.267)).toBe('~$4.30')
    expect(formatCost(9.96)).toBe('~$10')
    expect(formatCost(12.7)).toBe('~$13')
    expect(formatCost(127)).toBe('~$130')
    expect(formatCost(1270)).toBe('~$1,300')
  })

  it('says a cost of nothing, and of next to nothing, in words', () => {
    expect(formatCost(0)).toBe('Free')
    expect(formatCost(0.0031)).toBe('less than $0.01')
    expect(formatCost(0.006)).toBe('~$0.01')
  })
})
