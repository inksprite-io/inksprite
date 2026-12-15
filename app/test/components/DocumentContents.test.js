/* global HTMLElement */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import DocumentContents from '@/components/writer/tree/DocumentContents.vue'
import { useApplicationState } from '@/composables/useApplicationState'
import { clearContents } from '@/composables/useContents.js'

// What each document lists and where the writer is in it: the documents and
// the views that say so are `useContents`'s own business. What is folded is
// kept there as it is in the app.
const contents = reactive({ entries: {}, places: {} })
const goToEntry = vi.fn()
vi.mock('@/composables/useContents.js', async importOriginal => ({
  ...(await importOriginal()),
  goToEntry: (...args) => goToEntry(...args),
  useContents: () => ({
    entriesOf: id => contents.entries[id] ?? [],
    placeOf: id => contents.places[id] ?? -1,
  }),
}))

const HEIST = [
  { title: 'The vault', depth: 0 },
  { title: 'Getting in', depth: 1 },
  { title: 'The guard', depth: 1 },
  { title: 'His dog', depth: 2 },
  { title: 'Aftermath', depth: 0 },
]

/** The sidebar's panel, 600 pixels tall, with the contents at its foot. */
const Panel = {
  components: { DocumentContents },
  props: ['documentId'],
  emits: ['open-document', 'spare'],
  template: `<div data-panel>
    <DocumentContents
      story-id="story_1"
      :document-id="documentId"
      @open-document="$emit('open-document', $event)"
      @spare="$emit('spare', $event)"
    />
  </div>`,
}

/** The panel the list scrolls in, as far as the list's own business goes. */
const ScrollPanel = {
  template: '<div><div class="p-scrollpanel-content"><slot /></div></div>',
}

const mountContents = (documentId = 'doc_1') =>
  mount(Panel, {
    props: { documentId },
    attachTo: document.body,
    global: { plugins: [PrimeVue], directives: { tooltip: {} }, stubs: { ScrollPanel } },
  })

const list = wrapper => wrapper.find('[data-contents-list]')
/** What scrolls in it. */
const scrolling = wrapper => list(wrapper).find('.p-scrollpanel-content').element
const rows = wrapper => wrapper.findAll('[data-contents-entry]')
const heightOf = wrapper => list(wrapper).element.style.height

describe('DocumentContents', () => {
  const { getState, setState } = useApplicationState()
  /** The sizes happy-dom has none of, by element. */
  const sized = {}

  beforeEach(() => {
    vi.clearAllMocks()
    clearContents()
    contents.entries = { doc_1: HEIST, doc_2: [] }
    contents.places = {}
    setState('ui.contentsFolded', false)
    setState('ui.contentsShare', undefined)
    window.ResizeObserver = undefined
    for (const name of ['clientHeight', 'offsetHeight', 'offsetTop']) {
      sized[name] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)
    }
    // The panel is 600 tall, the list as tall as it is styled, a row 28.
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get() {
        if (this.hasAttribute('data-panel')) return 600
        const sized = this.classList.contains('p-scrollpanel-content') ? this.parentElement : this
        return Number.parseInt(sized.style.height, 10) || 0
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        return this.hasAttribute('data-contents-entry') ? 28 : 0
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
      configurable: true,
      get() {
        return Number(this.getAttribute('data-contents-entry') ?? 0) * 28
      },
    })
  })

  afterEach(() => {
    for (const [name, descriptor] of Object.entries(sized)) {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor)
      else delete HTMLElement.prototype[name]
    }
    document.body.innerHTML = ''
  })

  it('lists what the open document holds, each entry set in under the one that holds it', () => {
    const wrapper = mountContents()

    expect(rows(wrapper).map(row => row.text())).toEqual(HEIST.map(entry => entry.title))
    expect(rows(wrapper).map(row => row.element.style.paddingLeft)).toEqual([
      '24px',
      '36px',
      '36px',
      '48px',
      '24px',
    ])
    expect(wrapper.find('[data-contents]').attributes('aria-label')).toBe('Contents')
  })

  it('tints the entry the writer is in, and no other', async () => {
    contents.places = { doc_1: 2 }
    const wrapper = mountContents()

    const current = rows(wrapper).filter(row => row.attributes('aria-current') === 'location')
    expect(current.map(row => row.text())).toEqual(['The guard'])
    expect(current[0].classes()).toContain('text-primary-600')
    expect(rows(wrapper)[1].classes()).not.toContain('text-primary-600')

    contents.places = { doc_1: -1 }
    await nextTick()
    expect(wrapper.find('[aria-current]').exists()).toBe(false)
  })

  it('is the same height whatever is open, and empty with nothing to list', async () => {
    const wrapper = mountContents()
    await nextTick()
    // Two fifths of the panel until the writer says otherwise.
    expect(heightOf(wrapper)).toBe('240px')

    await wrapper.setProps({ documentId: 'doc_2' })
    expect(rows(wrapper)).toHaveLength(0)
    expect(heightOf(wrapper)).toBe('240px')
    // Nothing is said of a document with nothing to list.
    expect(wrapper.find('[data-contents]').text()).toBe('Contents')

    await wrapper.setProps({ documentId: '' })
    expect(rows(wrapper)).toHaveLength(0)
    expect(heightOf(wrapper)).toBe('240px')
  })

  it('goes to an entry on a click, and asks for its document to show', async () => {
    const wrapper = mountContents()
    await rows(wrapper)[3].trigger('click')

    expect(goToEntry).toHaveBeenCalledWith('doc_1', 3)
    // On a phone the document is another view, which the frame shows.
    expect(wrapper.emitted('open-document')).toEqual([['doc_1']])
  })

  it('folds to its heading, and hands the outline the height it gave up', async () => {
    const wrapper = mountContents()
    await nextTick()
    const heading = wrapper.find('[data-action="fold-contents"]')
    expect(heading.attributes('aria-expanded')).toBe('true')
    expect(wrapper.emitted('spare').at(-1)).toEqual([0])

    await heading.trigger('click')
    expect(heading.attributes('aria-expanded')).toBe('false')
    expect(rows(wrapper)).toHaveLength(0)
    expect(wrapper.find('[data-contents-edge]').exists()).toBe(false)
    // The outline keeps this much more under its rows, so it stays where it was.
    expect(wrapper.emitted('spare').at(-1)).toEqual([240])
    expect(getState('ui.contentsFolded')).toBe(true)

    await heading.trigger('click')
    expect(rows(wrapper)).toHaveLength(5)
    expect(wrapper.emitted('spare').at(-1)).toEqual([0])
    expect(getState('ui.contentsFolded')).toBe(false)
  })

  it('comes back folded where it was left folded, and at the size it was left', async () => {
    setState('ui.contentsFolded', true)
    setState('ui.contentsShare', 25)
    const wrapper = mountContents()
    await nextTick()

    expect(rows(wrapper)).toHaveLength(0)
    expect(wrapper.emitted('spare').at(-1)).toEqual([150])
    await wrapper.find('[data-action="fold-contents"]').trigger('click')
    expect(heightOf(wrapper)).toBe('150px')
  })

  it('takes a size kept wrong as the one it starts with, or the nearest it allows', async () => {
    for (const [kept, height] of [
      ['half', '240px'],
      [Number.NaN, '240px'],
      [2, '90px'],
      [500, '480px'],
    ]) {
      setState('ui.contentsShare', kept)
      const wrapper = mountContents()
      await nextTick()
      expect(heightOf(wrapper), String(kept)).toBe(height)
      wrapper.unmount()
    }
  })

  it('takes more of the panel or less as its edge is dragged, and keeps what it is left at', async () => {
    const wrapper = mountContents()
    await nextTick()
    const panel = wrapper.find('[data-panel]').element
    const section = wrapper.find('[data-contents]').element
    const edge = wrapper.find('[data-contents-edge]')
    panel.getBoundingClientRect = () => ({ top: 0, bottom: 600, height: 600 })
    section.getBoundingClientRect = () => ({ top: 360 })
    edge.element.setPointerCapture = vi.fn()

    // Taken hold of four pixels under the edge's own top.
    await edge.trigger('pointerdown', { clientY: 364, pointerId: 1 })
    expect(edge.element.setPointerCapture).toHaveBeenCalledWith(1)

    await edge.trigger('pointermove', { clientY: 304 })
    expect(heightOf(wrapper)).toBe('300px')
    // No further than it is allowed either way.
    await edge.trigger('pointermove', { clientY: 20 })
    expect(heightOf(wrapper)).toBe('480px')
    await edge.trigger('pointermove', { clientY: 590 })
    expect(heightOf(wrapper)).toBe('90px')
    expect(getState('ui.contentsShare')).toBeUndefined()

    await edge.trigger('pointermove', { clientY: 424 })
    await edge.trigger('pointerup')
    expect(heightOf(wrapper)).toBe('180px')
    expect(getState('ui.contentsShare')).toBe(30)

    // Let go of: it moves no more.
    await edge.trigger('pointermove', { clientY: 100 })
    expect(heightOf(wrapper)).toBe('180px')
  })

  it('keeps the entry the writer is in in sight as the document scrolls', async () => {
    contents.entries = {
      doc_1: Array.from({ length: 30 }, (_, at) => ({ title: `Scene ${at}`, depth: 0 })),
    }
    const wrapper = mountContents()
    await nextTick()
    const scroller = scrolling(wrapper)

    // Down past the foot of the list: brought up, with two entries showing after it.
    contents.places = { doc_1: 20 }
    await nextTick()
    await nextTick()
    expect(scroller.scrollTop).toBe(20 * 28 + 28 + 56 - 240)

    // One already in sight moves nothing.
    contents.places = { doc_1: 18 }
    await nextTick()
    await nextTick()
    expect(scroller.scrollTop).toBe(20 * 28 + 28 + 56 - 240)

    // Back up past its top: two showing before it.
    contents.places = { doc_1: 4 }
    await nextTick()
    await nextTick()
    expect(scroller.scrollTop).toBe(4 * 28 - 56)
  })

  it('stays where it is for an entry clicked in it, which was in sight to be clicked', async () => {
    contents.entries = {
      doc_1: Array.from({ length: 30 }, (_, at) => ({ title: `Scene ${at}`, depth: 0 })),
    }
    goToEntry.mockImplementation((id, index) => (contents.places = { [id]: index }))
    const wrapper = mountContents()
    await nextTick()
    const scroller = scrolling(wrapper)

    // The last row showing, clicked: following it would move it from under the pointer.
    await rows(wrapper)[8].trigger('click')
    await nextTick()
    await nextTick()
    expect(contents.places.doc_1).toBe(8)
    expect(scroller.scrollTop).toBe(0)

    // The document scrolled on from there is followed as before.
    contents.places = { doc_1: 20 }
    await nextTick()
    await nextTick()
    expect(scroller.scrollTop).toBe(20 * 28 + 28 + 56 - 240)
    goToEntry.mockReset()
  })

  it('follows another document to its place after a click on the entry the writer was in', async () => {
    const scenes = Array.from({ length: 30 }, (_, at) => ({ title: `Scene ${at}`, depth: 0 }))
    contents.entries = { doc_1: scenes, doc_2: scenes }
    contents.places = { doc_1: 2, doc_2: 2 }
    const wrapper = mountContents()
    await nextTick()
    await nextTick()
    const scroller = scrolling(wrapper)

    // Nothing comes of going to where the writer is: no place changes, so
    // the click is not one to remember.
    await rows(wrapper)[2].trigger('click')
    await nextTick()
    // The list scrolled on by hand, and then another document, at the same entry.
    scroller.scrollTop = 400
    await wrapper.setProps({ documentId: 'doc_2' })
    await nextTick()
    await nextTick()

    expect(scroller.scrollTop).toBe(0)
  })

  it('is one stop for the Tab key: the entry the writer is in, or the first', async () => {
    const wrapper = mountContents()
    const stops = () => rows(wrapper).map(row => row.attributes('tabindex'))
    expect(stops()).toEqual(['0', '-1', '-1', '-1', '-1'])

    contents.places = { doc_1: 3 }
    await nextTick()
    expect(stops()).toEqual(['-1', '-1', '-1', '0', '-1'])

    // A place past the end of the list, as one is while its headings are
    // being taken out: still a stop, the first.
    contents.places = { doc_1: 9 }
    await nextTick()
    expect(stops()).toEqual(['0', '-1', '-1', '-1', '-1'])
  })

  it('goes from entry to entry with the arrow keys, and to the first and the last', async () => {
    const wrapper = mountContents()
    const focused = () => document.activeElement?.getAttribute('data-contents-entry')
    rows(wrapper)[1].element.focus()

    await rows(wrapper)[1].trigger('keydown', { key: 'ArrowDown' })
    expect(focused()).toBe('2')
    await rows(wrapper)[2].trigger('keydown', { key: 'ArrowUp' })
    await rows(wrapper)[1].trigger('keydown', { key: 'ArrowUp' })
    expect(focused()).toBe('0')
    // No further than the ends.
    await rows(wrapper)[0].trigger('keydown', { key: 'ArrowUp' })
    expect(focused()).toBe('0')
    await rows(wrapper)[0].trigger('keydown', { key: 'End' })
    expect(focused()).toBe('4')
    await rows(wrapper)[4].trigger('keydown', { key: 'ArrowDown' })
    expect(focused()).toBe('4')
    await rows(wrapper)[4].trigger('keydown', { key: 'Home' })
    expect(focused()).toBe('0')

    // Any other key is the button's own, or the page's.
    const typed = await rows(wrapper)[0].trigger('keydown', { key: 'a' })
    expect(typed).toBeUndefined()
    expect(goToEntry).not.toHaveBeenCalled()
  })

  it('says the whole of a title cut short, on hovering over it, and nothing over one that fits', async () => {
    const wrapper = mountContents()
    const title = rows(wrapper)[1].find('span')
    const widths = { scrollWidth: 300, clientWidth: 120 }
    Object.defineProperty(title.element, 'scrollWidth', { get: () => widths.scrollWidth })
    Object.defineProperty(title.element, 'clientWidth', { get: () => widths.clientWidth })

    await title.trigger('mouseenter')
    expect(title.attributes('title')).toBe('Getting in')

    widths.scrollWidth = 100
    await title.trigger('mouseenter')
    expect(title.attributes('title')).toBeUndefined()
  })

  it('has rows the height of the outline’s: taller on a phone, where the outline’s are', () => {
    const wrapper = mountContents()
    // Looked at in a phone's width: the outline's rows are 40 pixels there,
    // with a menu button each, and 28 beside the editor.
    for (const row of rows(wrapper)) {
      expect(row.classes()).toEqual(expect.arrayContaining(['py-1', 'max-md:py-2.5']))
    }
  })

  describe('folding', () => {
    const titles = wrapper => rows(wrapper).map(row => row.text())
    /** The twisty before an entry, by the entry's place in the document. */
    const twisty = (wrapper, index) =>
      wrapper.find(`[data-contents-entry="${index}"] + [data-action="fold-entry"]`)
    const foldAll = wrapper => wrapper.find('[data-action="fold-all"]')
    const focused = () => document.activeElement?.getAttribute('data-contents-entry')

    it('has a twisty on each entry that holds others, which folds it and opens it again', async () => {
      const wrapper = mountContents()
      expect(wrapper.findAll('[data-action="fold-entry"]')).toHaveLength(2)
      expect(rows(wrapper).map(row => row.attributes('aria-expanded'))).toEqual([
        'true',
        undefined,
        'true',
        undefined,
        undefined,
      ])
      // The mouse's, as the outline's are: the keys fold from the entry.
      expect(twisty(wrapper, 0).attributes('tabindex')).toBe('-1')

      await twisty(wrapper, 0).trigger('click')
      expect(titles(wrapper)).toEqual(['The vault', 'Aftermath'])
      expect(rows(wrapper)[0].attributes('aria-expanded')).toBe('false')
      expect(twisty(wrapper, 0).attributes('aria-label')).toBe('Expand')

      await twisty(wrapper, 0).trigger('click')
      expect(titles(wrapper)).toEqual(HEIST.map(entry => entry.title))
      expect(twisty(wrapper, 0).attributes('aria-label')).toBe('Collapse')
    })

    it('folds everything in an entry with Option held, which opens one level at a time after', async () => {
      const wrapper = mountContents()

      await twisty(wrapper, 0).trigger('click', { altKey: true })
      expect(titles(wrapper)).toEqual(['The vault', 'Aftermath'])

      // Opened without Option: what was in it is still folded.
      await twisty(wrapper, 0).trigger('click')
      expect(titles(wrapper)).toEqual(['The vault', 'Getting in', 'The guard', 'Aftermath'])

      // Opened with it: all of it.
      await twisty(wrapper, 0).trigger('click')
      await twisty(wrapper, 0).trigger('click', { altKey: true })
      expect(titles(wrapper)).toEqual(HEIST.map(entry => entry.title))
    })

    it('keeps what is folded for its document, across documents and while the app is open', async () => {
      contents.entries = { doc_1: HEIST, doc_2: HEIST }
      const wrapper = mountContents()
      await twisty(wrapper, 2).trigger('click')
      expect(titles(wrapper)).not.toContain('His dog')

      // The same headings in another document are its own to fold.
      await wrapper.setProps({ documentId: 'doc_2' })
      expect(titles(wrapper)).toContain('His dog')

      await wrapper.setProps({ documentId: 'doc_1' })
      expect(titles(wrapper)).not.toContain('His dog')

      // The panel made again, as it is with another project open in between.
      wrapper.unmount()
      expect(titles(mountContents())).not.toContain('His dog')
    })

    it('tints the entry the writer’s place is folded under, and the place again once it shows', async () => {
      contents.places = { doc_1: 3 }
      const wrapper = mountContents()
      const tinted = () => wrapper.find('[aria-current="location"]').text()
      expect(tinted()).toBe('His dog')

      await twisty(wrapper, 2).trigger('click')
      expect(tinted()).toBe('The guard')
      await twisty(wrapper, 0).trigger('click')
      expect(tinted()).toBe('The vault')
      // The Tab key comes to it.
      expect(rows(wrapper)[0].attributes('tabindex')).toBe('0')

      await twisty(wrapper, 0).trigger('click', { altKey: true })
      expect(tinted()).toBe('His dog')
    })

    it('unfolds on the right arrow, and goes into an entry that is open', async () => {
      const wrapper = mountContents()
      await twisty(wrapper, 0).trigger('click')
      rows(wrapper)[0].element.focus()

      await rows(wrapper)[0].trigger('keydown', { key: 'ArrowRight' })
      expect(titles(wrapper)).toHaveLength(5)
      // The entry keeps the keys as it opens.
      expect(focused()).toBe('0')

      await rows(wrapper)[0].trigger('keydown', { key: 'ArrowRight' })
      expect(focused()).toBe('1')

      // An entry holding nothing has nothing to open.
      await rows(wrapper)[1].trigger('keydown', { key: 'ArrowRight' })
      expect(focused()).toBe('1')
    })

    it('folds on the left arrow, and goes out to the entry that holds one', async () => {
      const wrapper = mountContents()
      rows(wrapper)[3].element.focus()

      // From His dog out to The guard, which folds, then out to The vault.
      await rows(wrapper)[3].trigger('keydown', { key: 'ArrowLeft' })
      expect(focused()).toBe('2')
      await rows(wrapper)[2].trigger('keydown', { key: 'ArrowLeft' })
      expect(titles(wrapper)).not.toContain('His dog')
      expect(focused()).toBe('2')
      await rows(wrapper)[2].trigger('keydown', { key: 'ArrowLeft' })
      expect(focused()).toBe('0')

      // At the top there is no further out.
      await rows(wrapper)[0].trigger('keydown', { key: 'ArrowLeft' })
      expect(titles(wrapper)).toEqual(['The vault', 'Aftermath'])
      await rows(wrapper)[0].trigger('keydown', { key: 'ArrowLeft' })
      expect(focused()).toBe('0')
    })

    it('goes down and up past what is folded', async () => {
      const wrapper = mountContents()
      await twisty(wrapper, 0).trigger('click')
      rows(wrapper)[0].element.focus()

      await rows(wrapper)[0].trigger('keydown', { key: 'ArrowDown' })
      expect(focused()).toBe('4')
    })

    it('folds every entry from the heading, or with none left open, opens every one', async () => {
      const wrapper = mountContents()
      expect(foldAll(wrapper).attributes('aria-label')).toBe('Collapse all')

      await foldAll(wrapper).trigger('click')
      expect(titles(wrapper)).toEqual(['The vault', 'Aftermath'])
      expect(foldAll(wrapper).attributes('aria-label')).toBe('Expand all')
      // Each one is folded, not only the outermost.
      await twisty(wrapper, 0).trigger('click')
      expect(titles(wrapper)).not.toContain('His dog')
      expect(foldAll(wrapper).attributes('aria-label')).toBe('Collapse all')

      await foldAll(wrapper).trigger('click')
      await foldAll(wrapper).trigger('click')
      expect(titles(wrapper)).toEqual(HEIST.map(entry => entry.title))
    })

    it('has nothing to fold all in a list where nothing holds others', async () => {
      contents.entries = {
        doc_1: [
          { title: 'One', depth: 0 },
          { title: 'Two', depth: 0 },
        ],
      }
      const wrapper = mountContents()

      expect(foldAll(wrapper).exists()).toBe(false)
      expect(wrapper.find('[data-action="fold-entry"]').exists()).toBe(false)
    })
  })

  describe('the search', () => {
    const titles = wrapper => rows(wrapper).map(row => row.text())
    const field = wrapper => wrapper.find('input[data-contents-query]')
    const magnifier = wrapper => wrapper.find('[data-action="search-contents"]')
    const marked = wrapper => wrapper.findAll('mark').map(mark => mark.text())

    /** Open the search and type in it. */
    const search = async (wrapper, words) => {
      await magnifier(wrapper).trigger('click')
      await nextTick()
      await field(wrapper).setValue(words)
    }

    it('opens on the magnifier, its field in the heading’s place and the keys in it', async () => {
      const wrapper = mountContents()
      const heading = wrapper.find('[data-action="fold-contents"]')
      expect(heading.text()).toBe('Contents')

      await magnifier(wrapper).trigger('click')
      await nextTick()

      expect(document.activeElement).toBe(field(wrapper).element)
      expect(field(wrapper).attributes('placeholder')).toBe('Search contents')
      // The heading's words give way, and it is still named for what it folds.
      expect(heading.text()).toBe('')
      expect(heading.attributes('aria-label')).toBe('Contents')
      expect(magnifier(wrapper).exists()).toBe(false)
      expect(wrapper.find('[data-action="fold-all"]').exists()).toBe(false)
      // Nothing typed, nothing narrowed.
      expect(titles(wrapper)).toEqual(HEIST.map(entry => entry.title))
    })

    it('has no magnifier with nothing to search', () => {
      expect(magnifier(mountContents('doc_2')).exists()).toBe(false)
    })

    it('lists the entries found, each under those that hold it, greyed, and marks what was found', async () => {
      const wrapper = mountContents()
      await search(wrapper, 'DOG')

      expect(titles(wrapper)).toEqual(['The vault', 'The guard', 'His dog'])
      expect(rows(wrapper).map(row => row.classes().includes('text-surface-400'))).toEqual([
        true,
        true,
        false,
      ])
      expect(marked(wrapper)).toEqual(['dog'])
      // Each where it stands in the document.
      expect(rows(wrapper).map(row => row.element.style.paddingLeft)).toEqual([
        '24px',
        '36px',
        '48px',
      ])
    })

    it('finds what is folded away, with no twisties in what it lists', async () => {
      const wrapper = mountContents()
      await wrapper.find('[data-action="fold-all"]').trigger('click')
      await search(wrapper, 'the')

      expect(titles(wrapper)).toEqual(['The vault', 'The guard'])
      expect(wrapper.find('[data-action="fold-entry"]').exists()).toBe(false)
      expect(marked(wrapper)).toEqual(['The', 'The'])
    })

    it('lists nothing when nothing is found', async () => {
      const wrapper = mountContents()
      await search(wrapper, 'crowbar')

      expect(rows(wrapper)).toHaveLength(0)
      expect(wrapper.find('[data-contents-list]').exists()).toBe(true)
    })

    it('shows what it found from the top', async () => {
      const wrapper = mountContents()
      scrolling(wrapper).scrollTop = 100
      await search(wrapper, 'a')
      await nextTick()

      expect(scrolling(wrapper).scrollTop).toBe(0)
    })

    it('goes to the first entry found on Enter, not one that holds it', async () => {
      const wrapper = mountContents()
      await search(wrapper, 'dog')

      await field(wrapper).trigger('keydown', { key: 'Enter' })

      expect(goToEntry).toHaveBeenCalledWith('doc_1', 3)
      expect(wrapper.emitted('open-document')).toEqual([['doc_1']])
    })

    it('goes nowhere on Enter with nothing typed', async () => {
      const wrapper = mountContents()
      await search(wrapper, '   ')

      await field(wrapper).trigger('keydown', { key: 'Enter' })
      expect(goToEntry).not.toHaveBeenCalled()
    })

    it('goes from the field into the list on the down arrow, and back up to it from the first row', async () => {
      const wrapper = mountContents()
      await search(wrapper, 'g')

      await field(wrapper).trigger('keydown', { key: 'ArrowDown' })
      expect(document.activeElement).toBe(rows(wrapper)[0].element)

      await rows(wrapper)[0].trigger('keydown', { key: 'ArrowDown' })
      expect(document.activeElement).toBe(rows(wrapper)[1].element)
      await rows(wrapper)[1].trigger('keydown', { key: 'ArrowUp' })
      await rows(wrapper)[0].trigger('keydown', { key: 'ArrowUp' })
      expect(document.activeElement).toBe(field(wrapper).element)
    })

    it('closes on Escape in its field, and nothing else does, the keys going back to the magnifier', async () => {
      const wrapper = mountContents()
      const outside = vi.fn()
      document.body.addEventListener('keydown', outside)
      await search(wrapper, 'dog')

      await field(wrapper).trigger('keydown', { key: 'Escape' })
      await nextTick()

      expect(field(wrapper).exists()).toBe(false)
      expect(titles(wrapper)).toEqual(HEIST.map(entry => entry.title))
      expect(wrapper.find('[data-action="fold-contents"]').text()).toBe('Contents')
      expect(document.activeElement).toBe(magnifier(wrapper).element)
      expect(outside).not.toHaveBeenCalled()
      document.body.removeEventListener('keydown', outside)

      // Opened again, it has forgotten what it looked for.
      await magnifier(wrapper).trigger('click')
      await nextTick()
      expect(field(wrapper).element.value).toBe('')
    })

    it('closes on its ×, and on another document', async () => {
      const wrapper = mountContents()
      await search(wrapper, 'dog')
      await wrapper.find('[data-action="close-contents-search"]').trigger('click')
      expect(field(wrapper).exists()).toBe(false)

      contents.entries = { doc_1: HEIST, doc_2: HEIST }
      await search(wrapper, 'dog')
      await wrapper.setProps({ documentId: 'doc_2' })
      expect(field(wrapper).exists()).toBe(false)
      expect(titles(wrapper)).toEqual(HEIST.map(entry => entry.title))
    })

    it('closes as the panel folds', async () => {
      const wrapper = mountContents()
      await search(wrapper, 'dog')

      await wrapper.find('[data-action="fold-contents"]').trigger('click')
      await wrapper.find('[data-action="fold-contents"]').trigger('click')

      expect(field(wrapper).exists()).toBe(false)
      expect(titles(wrapper)).toEqual(HEIST.map(entry => entry.title))
    })
  })
})
