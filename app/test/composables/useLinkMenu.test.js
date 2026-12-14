import { describe, it, expect, vi, afterEach } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { linkAtCaret, useLinkMenu, useMessageLinks } from '../../src/composables/useLinkMenu.js'

vi.mock('../../src/composables/useDocumentLinks.js', () => ({
  useDocumentLinks: () => ({
    suggest: (query, _from, { words } = {}) =>
      DOCUMENTS.filter(entry => entry.title.toLowerCase().includes(query.toLowerCase())).map(
        entry => (words ? { ...entry, words: 120 } : entry)
      ),
    chatLink: (href, words) => `[${words}](<${decodeURI(href).replace(/\.md$/, '')}>)`,
    chatPath: href => decodeURI(href).replace(/\.md$/, ''),
    completion: completion,
  }),
}))

const completion = vi.hoisted(() => vi.fn(entry => entry.title))

/** @type {import('@vue/test-utils').VueWrapper[]} */
const mounted = []

afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
})

const DOCUMENTS = [
  { key: 'cast', title: 'Cast list', detail: 'Notes', href: 'Notes/Cast%20list.md' },
  { key: 'plan', title: 'Plan', detail: '', href: 'Plan.md' },
]

/**
 * A field in a row as the chat lays it out, its keys heard on the way down.
 *
 * @param {Object} [options]
 * @param {{attach?: boolean}} [options.message] - The chat's own menu,
 *   with these options, in place of one given its suggestions here
 */
const setup = async ({ message } = {}) => {
  const sent = vi.fn()
  const suggest = vi.fn(query =>
    DOCUMENTS.filter(entry => entry.title.toLowerCase().includes(query.toLowerCase()))
  )
  const textFor = vi.fn((entry, before, attach) =>
    before.startsWith('/') ? entry.href : `${attach ? '@' : ''}[${entry.title}](</${entry.href}>)`
  )
  // A name for the documents, none for the rest, as for a heading.
  const complete = vi.fn(entry => (entry.key === 'plan' ? null : entry.title))
  let menu

  const Host = defineComponent({
    setup() {
      const field = ref(null)
      const draft = ref('')
      menu = message
        ? useMessageLinks('story', field, draft, message)
        : useLinkMenu(field, draft, { suggest, textFor, complete })
      return { field, draft }
    },
    render() {
      return h('div', { onKeydownCapture: menu.onKeydown }, [
        h('textarea', {
          ref: 'field',
          value: this.draft,
          onInput: event => (this.draft = event.target.value),
        }),
      ])
    },
  })

  const wrapper = mount(Host, { attachTo: document.body })
  mounted.push(wrapper)
  await nextTick()
  const field = /** @type {HTMLTextAreaElement} */ (wrapper.find('textarea').element)
  field.focus()
  field.addEventListener('keydown', event => {
    if (event.key === 'Enter') sent(event)
  })

  /** Type the draft whole, with the caret where it says (the end, unless told). */
  const type = async (text, caret = text.length) => {
    field.value = text
    field.setSelectionRange(caret, caret)
    field.dispatchEvent(new window.Event('input'))
    await nextTick()
  }

  /** Press a key in the field. */
  const press = async key => {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    field.dispatchEvent(event)
    await nextTick()
    await nextTick()
    return event
  }

  return {
    type,
    press,
    sent,
    suggest,
    complete,
    caret: () => field.selectionStart,
    draft: () => wrapper.vm.draft,
    open: () => menu.open.value,
    titles: () => menu.entries.value.map(entry => entry.title),
    words: () => menu.entries.value.map(entry => entry.words),
    active: () => menu.entries.value[menu.active.value]?.title,
  }
}

describe('linkAtCaret', () => {
  it('finds the `[[` before the caret, and what was typed since', () => {
    expect(linkAtCaret('See [[Cast li', 13)).toEqual({ start: 4, query: 'Cast li' })
    expect(linkAtCaret('See [[Cast li and more', 13)).toEqual({ start: 4, query: 'Cast li' })
    expect(linkAtCaret('See [[Cast]] here', 17)).toBeNull()
    expect(linkAtCaret('See [Cast', 9)).toBeNull()
    expect(linkAtCaret('See [[Cast\nlist', 15)).toBeNull()
  })

  it('finds an `@` at the start of a word, which attaches what is picked', () => {
    expect(linkAtCaret('@', 1)).toEqual({ start: 0, query: '', attach: true })
    expect(linkAtCaret('Read @Cast li', 13)).toEqual({ start: 5, query: 'Cast li', attach: true })
    expect(linkAtCaret('Read (@Ca', 9)).toEqual({ start: 6, query: 'Ca', attach: true })
  })

  it('takes no `@` in an address, on its own between words, or before a link', () => {
    expect(linkAtCaret('me@example', 10)).toBeNull()
    expect(linkAtCaret('meet @ five', 11)).toBeNull()
    expect(linkAtCaret('Read @[Cast](</Cast.md>)', 24)).toBeNull()
    expect(linkAtCaret('Read @[Cast', 11)).toBeNull()
  })
})

describe('useLinkMenu', () => {
  it('lists what the name after `[[` could be, as it is typed', async () => {
    const chat = await setup()
    await chat.type('Can you read [[')
    expect(chat.open()).toBe(true)
    expect(chat.titles()).toEqual(['Cast list', 'Plan'])
    await chat.type('Can you read [[ca')
    expect(chat.titles()).toEqual(['Cast list'])
    expect(chat.suggest).toHaveBeenLastCalledWith('ca')
  })

  it('puts in the one picked with Enter, instead of sending, and the caret after it', async () => {
    const chat = await setup()
    await chat.type('Read [[ and tell me.', 7)
    await chat.press('ArrowDown')
    expect(chat.active()).toBe('Plan')
    const enter = await chat.press('Enter')
    expect(enter.defaultPrevented).toBe(true)
    expect(chat.sent).not.toHaveBeenCalled()
    expect(chat.draft()).toBe('Read [Plan](</Plan.md>) and tell me.')
    expect(chat.open()).toBe(false)
  })

  it('lists what the name after `@` could be, and attaches the one picked', async () => {
    const chat = await setup()
    await chat.type('Is @ca')
    expect(chat.titles()).toEqual(['Cast list'])
    expect(chat.suggest).toHaveBeenLastCalledWith('ca', true)
    await chat.press('Enter')
    expect(chat.draft()).toBe('Is @[Cast list](</Notes/Cast%20list.md>)')
    expect(chat.open()).toBe(false)
  })

  it('puts in what the command takes after one', async () => {
    const chat = await setup()
    await chat.type('/explore [[cas')
    await chat.press('Enter')
    expect(chat.draft()).toBe('/explore Notes/Cast%20list.md')
  })

  it('fills in the name of the one highlighted on Tab, the list left open to go on from it', async () => {
    const chat = await setup()
    await chat.type('Read [[ca and tell me.', 9)
    const tab = await chat.press('Tab')
    expect(tab.defaultPrevented).toBe(true)
    expect(chat.draft()).toBe('Read [[Cast list and tell me.')
    expect(chat.caret()).toBe('Read [[Cast list'.length)
    expect(chat.open()).toBe(true)
    expect(chat.suggest).toHaveBeenLastCalledWith('Cast list')
  })

  it('puts in on Tab one with no name to fill in, as a heading', async () => {
    const chat = await setup()
    await chat.type('Read [[pl')
    await chat.press('Tab')
    expect(chat.draft()).toBe('Read [Plan](</Plan.md>)')
    expect(chat.open()).toBe(false)
  })

  it('attaches on Tab what `@` picks, a name being nothing to go on from there', async () => {
    const chat = await setup()
    await chat.type('Is @ca')
    await chat.press('Tab')
    expect(chat.complete).not.toHaveBeenCalled()
    expect(chat.draft()).toBe('Is @[Cast list](</Notes/Cast%20list.md>)')
  })

  it('puts the list away on Escape, until the `[[` is typed again', async () => {
    const chat = await setup()
    await chat.type('Read [[ca')
    await chat.press('Escape')
    expect(chat.open()).toBe(false)
    await chat.type('Read [[cas')
    expect(chat.open()).toBe(false)
    // Enter is the field's again.
    await chat.press('Enter')
    expect(chat.sent).toHaveBeenCalled()
    await chat.type('Read [[cas and [[')
    expect(chat.open()).toBe(true)
  })

  it('stays shut when nothing could be meant', async () => {
    const chat = await setup()
    await chat.type('Read [[zz')
    expect(chat.open()).toBe(false)
    await chat.press('Enter')
    expect(chat.sent).toHaveBeenCalled()
  })
})

describe('useMessageLinks', () => {
  it('links what `[[` picks, and attaches what `@` picks with its length', async () => {
    const chat = await setup({ message: {} })
    await chat.type('Read [[pl')
    await chat.press('Enter')
    expect(chat.draft()).toBe('Read [Plan](</Plan>)')
    await chat.type('Read @ca')
    expect(chat.words()).toEqual([120])
    await chat.press('Enter')
    expect(chat.draft()).toBe('Read @[Cast list](</Notes/Cast list>)')
  })

  it('fills in on Tab the name of a document or a folder, as `[[` lists folders too', async () => {
    const chat = await setup({ message: {} })
    await chat.type('Read [[pl')
    await chat.press('Tab')
    expect(chat.draft()).toBe('Read [[Plan')
    expect(completion).toHaveBeenLastCalledWith(DOCUMENTS[1], '', { folders: true })
  })

  it('puts in the path after a command, and attaches nothing there', async () => {
    const chat = await setup({ message: {} })
    await chat.type('/explore [[ca')
    await chat.press('Enter')
    expect(chat.draft()).toBe('/explore Notes/Cast list')
    await chat.type('/explore @ca')
    expect(chat.open()).toBe(false)
  })

  it('links, and offers nothing to attach, where nothing is attached', async () => {
    const chat = await setup({ message: { attach: false } })
    await chat.type('As @ca')
    expect(chat.open()).toBe(false)
    await chat.type('As [[ca')
    expect(chat.titles()).toEqual(['Cast list'])
  })
})
