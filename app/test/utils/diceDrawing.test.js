import { describe, it, expect } from 'vitest'
import { diceHtml } from '@/utils/diceDrawing.js'

/**
 * The dice drawn, as elements to look at.
 *
 * @param {import('@/ai/tools/rpg/index.js').DiceRow} row
 * @returns {HTMLElement[]}
 */
function draw(row) {
  const holder = document.createElement('div')
  holder.innerHTML = diceHtml(row)
  return /** @type {HTMLElement[]} */ ([...holder.children])
}

describe('diceHtml', () => {
  it('draws the six dice of a table in their shapes, with what each came up', () => {
    for (const sides of [4, 8, 10, 12, 20]) {
      const [die] = draw({ sides, dice: [{ face: 3 }] })
      expect(die.dataset.die).toBe(`d${sides}`)
      expect(die.querySelector('svg path')).not.toBeNull()
      expect(die.textContent).toBe('3')
    }
  })

  it('draws a d6 with its pips, and keeps its number for what reads it as text', () => {
    const [five, one] = draw({ sides: 6, dice: [{ face: 5 }, { face: 1 }] })

    expect(five.dataset.die).toBe('d6')
    expect(five.querySelectorAll('circle')).toHaveLength(5)
    expect(one.querySelectorAll('circle')).toHaveLength(1)
    expect(five.textContent).toBe('5')
  })

  it('draws any other die as a round token, however long its number', () => {
    const dice = [7, 39, 100, 1000000].map(sides => draw({ sides, dice: [{ face: 5 }] })[0])
    const [lottery] = draw({ sides: 1000000, dice: [{ face: 482193 }] })

    for (const die of dice) {
      expect(die.classList.contains('die-token')).toBe(true)
      expect(die.querySelector('svg')).toBeNull()
    }
    expect(lottery.textContent).toBe('482193')
  })

  it("writes a d100's 100 as 00, as the die has it, and no other die's", () => {
    const [hundred, ninety] = draw({ sides: 100, dice: [{ face: 100 }, { face: 90 }] })
    const [other] = draw({ sides: 101, dice: [{ face: 100 }] })

    expect(hundred.textContent).toBe('00')
    expect(ninety.textContent).toBe('90')
    expect(other.textContent).toBe('100')
  })

  it('marks a natural 20 and a natural 1 on a d20, and nothing else', () => {
    const [high, low, middle] = draw({ sides: 20, dice: [{ face: 20 }, { face: 1 }, { face: 9 }] })

    expect(high.dataset.crit).toBe('high')
    expect(low.dataset.crit).toBe('low')
    expect(middle.dataset.crit).toBeUndefined()
    for (const [sides, face] of [
      [6, 6],
      [6, 1],
      [4, 1],
      [7, 7],
      [100, 100],
    ]) {
      expect(draw({ sides, dice: [{ face }] })[0].dataset.crit).toBeUndefined()
    }
  })

  it('strikes a die the roll dropped, and marks nothing else about it', () => {
    const [dropped, kept] = draw({ sides: 20, dice: [{ face: 20, dropped: true }, { face: 3 }] })

    expect(dropped.tagName).toBe('S')
    expect(dropped.dataset.dropped).toBe('')
    expect(dropped.dataset.crit).toBeUndefined()
    expect(kept.tagName).toBe('SPAN')
  })

  it('puts nothing but whole numbers into the page, whatever a stored roll says', () => {
    const meta = '<meta http-equiv="refresh" content="0;url=https://example.com/">'
    const holder = document.createElement('div')
    holder.innerHTML = diceHtml({
      sides: 6,
      dice: /** @type {any} */ ([
        { face: meta },
        { face: '__proto__' },
        { face: 2.5 },
        { face: 3 },
      ]),
    })

    expect(holder.querySelector('meta')).toBeNull()
    expect([...holder.children].map(die => die.textContent)).toEqual(['3'])
    expect(diceHtml({ sides: /** @type {any} */ ('<b>'), dice: [{ face: 3 }] })).toBe('')
  })

  it('draws the dice in the order given', () => {
    const faces = draw({ sides: 8, dice: [{ face: 2, dropped: true }, { face: 7 }, { face: 5 }] })

    expect(faces.map(die => die.textContent)).toEqual(['2', '7', '5'])
  })
})
