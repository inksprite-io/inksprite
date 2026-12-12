import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { CALLOUTS, CALLOUT_ICONS, calloutMarker, calloutTitle } from '@/utils/callouts.js'
import { ICON_CREDITS } from '@/config/credits.js'

describe('calloutMarker', () => {
  it('reads the kind, the kind as known, and the rest of the line', () => {
    expect(calloutMarker("[!roll] The goblin's attack: d20+4")).toEqual({
      kind: 'roll',
      known: CALLOUTS.roll,
      fold: '',
      rest: "The goblin's attack: d20+4",
    })
    expect(calloutMarker('[!NOTE]')).toMatchObject({ kind: 'note', known: CALLOUTS.note, rest: '' })
    expect(calloutMarker('[!tip]-  Folded')).toMatchObject({
      kind: 'tip',
      fold: '-',
      rest: 'Folded',
    })
    expect(calloutMarker('[!tip]+ Open')).toMatchObject({ kind: 'tip', fold: '+', rest: 'Open' })
    expect(calloutMarker('[!NOTE]\nOn the next line')).toMatchObject({ kind: 'note' })
  })

  it('reads a kind it doesn’t know, as known to nothing', () => {
    expect(calloutMarker('[!quest-log] The barrow')).toMatchObject({
      kind: 'quest-log',
      known: null,
    })
    expect(calloutMarker('[!constructor]')?.known).toBeNull()
  })

  it('finds no marker anywhere but at the start, or where a link could be meant', () => {
    expect(calloutMarker('A [!roll] later')).toBeNull()
    expect(calloutMarker('[!roll](https://example.com)')).toBeNull()
    expect(calloutMarker('[!roll]x')).toBeNull()
    expect(calloutMarker('[!] nothing')).toBeNull()
  })
})

describe('calloutTitle', () => {
  it('names a kind it knows by its word, and any other as it was written', () => {
    expect(calloutTitle('roll-table')).toBe('Table')
    expect(calloutTitle('quest-log')).toBe('Quest log')
  })
})

describe('callout icons', () => {
  const style = readFileSync('src/style.css', 'utf8')
  const own = Object.values(CALLOUTS)
    .map(kind => kind.icon)
    .filter(icon => !icon.startsWith('pi-'))

  it('has a file for every icon of the app’s own a kind names, drawn and credited', () => {
    for (const icon of own) {
      const file = CALLOUT_ICONS[icon]
      expect(file, icon).toBeDefined()
      expect(existsSync(`public/static/icons/${file}`), file).toBe(true)
      expect(style, icon).toContain(`[data-icon='${icon}']`)
      expect(style, file).toContain(`/static/icons/${file}`)
      expect(ICON_CREDITS.find(credit => credit.file === file)?.usedAs, file).toContain(file)
    }
  })
})
