/* global location */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useDocumentLinks } from '@/composables/useDocumentLinks.js'
import { usePictureViewer } from '@/composables/usePictureViewer.js'

const docs = [
  { id: 'root_s', parentId: 's', type: 'folder', title: 'Novel' },
  { id: 'notes', parentId: 'root_s', type: 'folder', title: 'Notes' },
  {
    id: 'cast',
    parentId: 'notes',
    type: 'text',
    title: 'Cast list',
    pictures: { 'gate.png': { mime: 'image/png' } },
    content: '# Cast list\n\nWho.\n\n## The crew\n\nA pilot.\n\n## The cook\n\nSoup.',
  },
  { id: 'drafts', parentId: 'root_s', type: 'folder', title: 'Drafts' },
  { id: 'one', parentId: 'drafts', type: 'text', title: 'Chapter 1' },
]

const { mockApi, openUrl, editorRequest } = vi.hoisted(() => ({
  mockApi: {
    get: vi.fn(),
    childrenOf: vi.fn(),
    open: vi.fn(),
    displayTitle: doc => doc.title,
    titlesOf: vi.fn(),
    pathOf: vi.fn(),
    isPlain: () => false,
    currentContent: vi.fn(),
  },
  openUrl: vi.fn(),
  editorRequest: { show: vi.fn(), goToHeading: vi.fn() },
}))
vi.mock('@/composables/useDocuments.js', () => ({ useDocuments: () => mockApi }))
vi.mock('@/composables/useEditorRequest.js', () => ({ useEditorRequest: () => editorRequest }))
vi.mock('@/platform/open.js', () => ({ openUrl }))

describe('useDocumentLinks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockApi.get.mockImplementation(id => docs.find(doc => doc.id === id) ?? null)
    mockApi.childrenOf.mockImplementation(parentId => docs.filter(doc => doc.parentId === parentId))
    const titles = id => {
      const out = []
      for (let at = mockApi.get(id); at && at.id !== 'root_s'; at = mockApi.get(at.parentId)) {
        out.unshift(at.title)
      }
      return out
    }
    mockApi.titlesOf.mockImplementation(titles)
    mockApi.pathOf.mockImplementation(id => titles(id).join('/'))
    mockApi.currentContent.mockImplementation(id => mockApi.get(id)?.content ?? '')
  })

  describe('open', () => {
    it('opens the document a link goes to, and the editor with it', () => {
      useDocumentLinks('s').open('../Notes/Cast%20list.md', 'one')
      expect(mockApi.open).toHaveBeenCalledWith('cast', { preview: true })
      expect(editorRequest.show).toHaveBeenCalled()
      expect(openUrl).not.toHaveBeenCalled()
    })

    it('opens a web address outside the app, as before', () => {
      useDocumentLinks('s').open('https://example.com', 'one')
      expect(openUrl).toHaveBeenCalledWith('https://example.com')
      expect(mockApi.open).not.toHaveBeenCalled()
    })

    it('goes nowhere when there is no such document', () => {
      useDocumentLinks('s').open('../Notes/Nobody%20here.md', 'one')
      expect(mockApi.open).not.toHaveBeenCalled()
      expect(openUrl).not.toHaveBeenCalled()
    })

    it("shows a document's own picture at its own size, from a chat as from a document", () => {
      const viewer = usePictureViewer()
      useDocumentLinks('s').open('.images/cast/gate.png')
      expect(viewer.shown.value).toMatchObject({ key: 'cast/gate.png' })
      expect(mockApi.open).not.toHaveBeenCalled()
      viewer.close()
    })

    it('goes on to the heading a link names, in the document it opens', () => {
      useDocumentLinks('s').open('../Notes/Cast%20list.md#The%20crew', 'one')
      expect(mockApi.open).toHaveBeenCalledWith('cast', { preview: true })
      expect(editorRequest.goToHeading).toHaveBeenCalledWith('cast', 'The crew')
      useDocumentLinks('s').open('#The%20cook', 'cast')
      expect(editorRequest.goToHeading).toHaveBeenLastCalledWith('cast', 'The cook')
    })

    it('opens nothing for a link to a folder', () => {
      useDocumentLinks('s').open('../Notes', 'one')
      expect(mockApi.open).not.toHaveBeenCalled()
    })
  })

  describe('addressFor', () => {
    it('links a document named by a project path or by its name alone', () => {
      const links = useDocumentLinks('s')
      expect(links.addressFor('Notes/Cast list', 'one')).toBe('../Notes/Cast%20list.md')
      expect(links.addressFor('/Notes/Cast list', 'one')).toBe('../Notes/Cast%20list.md')
      expect(links.addressFor('cast list', 'one')).toBe('../Notes/Cast%20list.md')
      expect(links.addressFor('Notes/Cast list#who', 'one')).toBe('../Notes/Cast%20list.md#who')
    })

    it('keeps a relative path that names nothing, and makes the rest web addresses', () => {
      const links = useDocumentLinks('s')
      expect(links.addressFor('../Later/Not yet.md', 'one')).toBe('../Later/Not%20yet.md')
      expect(links.addressFor('example.com', 'one')).toBe('https://example.com')
      expect(links.addressFor('mailto:a@example.com', 'one')).toBe('mailto:a@example.com')
      expect(links.addressFor('  ', 'one')).toBe('')
    })
  })

  describe('copy and paste', () => {
    it('carries a link as a path from the top, and writes it from where it is pasted', () => {
      const links = useDocumentLinks('s')
      const copied = links.copiedHref('../Notes/Cast%20list.md', 'one')
      expect(copied).toBe('/Notes/Cast%20list.md')
      // Into a document beside it, and into one in the folder it links to.
      expect(links.pastedHref(copied, 'one')).toBe('../Notes/Cast%20list.md')
      expect(links.pastedHref(copied, 'cast')).toBe('Cast%20list.md')
    })

    it('keeps a link into the document itself as its place in it', () => {
      const links = useDocumentLinks('s')
      const copied = links.copiedHref('#who', 'cast')
      expect(copied).toBe('/Notes/Cast%20list.md#who')
      expect(links.pastedHref(copied, 'cast')).toBe('#who')
      expect(links.pastedHref(copied, 'one')).toBe('../Notes/Cast%20list.md#who')
    })

    it("leaves web addresses, a document's own pictures and what names nothing as they are", () => {
      const links = useDocumentLinks('s')
      for (const href of [
        'https://example.com',
        '.images/cast/gate.png',
        '../Later/Not%20yet.md',
      ]) {
        expect(links.copiedHref(href, 'one')).toBe(href)
      }
      expect(links.pastedHref('/Nowhere/at%20all.md', 'one')).toBe('/Nowhere/at%20all.md')
      expect(links.pastedHref('mailto:a@example.com', 'one')).toBe('mailto:a@example.com')
    })
  })

  describe('suggest', () => {
    it('offers the documents a name could be, the likeliest first, and no folders', () => {
      const links = useDocumentLinks('s')
      expect(links.suggest('', 'one').map(entry => entry.title)).toEqual(['Cast list', 'Chapter 1'])
      expect(links.suggest('ch', 'cast')).toEqual([
        { key: 'one', title: 'Chapter 1', detail: 'Drafts', href: '../Drafts/Chapter%201.md' },
      ])
      // A word in the name, then anywhere in the path.
      expect(links.suggest('list', 'one').map(entry => entry.key)).toEqual(['cast'])
      expect(links.suggest('notes', 'one').map(entry => entry.key)).toEqual(['cast'])
      expect(links.suggest('nobody', 'one')).toEqual([])
    })

    it('offers folders too where they are asked for, as a chat’s message does', () => {
      const links = useDocumentLinks('s')
      expect(links.suggest('notes', 'one', { folders: true })[0]).toMatchObject({
        title: 'Notes',
        folder: true,
      })
    })

    it('says how long each document is where that is asked, for one to be attached whole', () => {
      const links = useDocumentLinks('s')
      const [entry] = links.suggest('cast', 'one', { words: true })
      expect(entry.words).toBeTypeOf('number')
      expect(links.suggest('cast', 'one')[0]).not.toHaveProperty('words')
    })

    it('offers every match, up to a limit', () => {
      const links = useDocumentLinks('s')
      expect(links.suggest('', 'one', { limit: 1 })).toHaveLength(1)
    })

    it('offers the headings of the document named before a `#`, or of this one', () => {
      const links = useDocumentLinks('s')
      expect(links.suggest('Cast list#cr', 'one')).toEqual([
        {
          key: 'cast#1',
          title: 'The crew',
          detail: 'Cast list',
          href: '../Notes/Cast%20list.md#The%20crew',
          heading: true,
        },
      ])
      expect(links.suggest('#', 'cast').map(entry => entry.href)).toEqual([
        '#Cast%20list',
        '#The%20crew',
        '#The%20cook',
      ])
    })
  })

  describe('completion', () => {
    /** The project, with these documents more in it. */
    const adding = (/** @type {any[]} */ ...more) => {
      const all = [...docs, ...more]
      mockApi.get.mockImplementation(id => all.find(doc => doc.id === id) ?? null)
      mockApi.childrenOf.mockImplementation(parentId =>
        all.filter(doc => doc.parentId === parentId)
      )
    }

    it("fills in a document's name, for a `#` and one of its headings after it", () => {
      const links = useDocumentLinks('s')
      const [entry] = links.suggest('cas', 'one')
      expect(links.completion(entry, 'one')).toBe('Cast list')
      expect(links.suggest('Cast list#cr', 'one').map(each => each.title)).toEqual(['The crew'])
    })

    it('fills in its path where another of its name would come up first', () => {
      adding({
        id: 'old',
        parentId: 'drafts',
        type: 'text',
        title: 'Cast list',
        content: '# Cast list\n\n## The old crew',
      })
      const links = useDocumentLinks('s')
      const [first, second] = links.suggest('cast', 'one')
      expect(links.completion(first, 'one')).toBe('Cast list')
      expect(links.completion(second, 'one')).toBe('Drafts/Cast list')
      // The path brings up that one, and its headings.
      expect(links.suggest('Drafts/Cast list', 'one')[0].key).toBe('old')
      expect(links.suggest('Drafts/Cast list#cr', 'one').map(each => each.title)).toEqual([
        'The old crew',
      ])
    })

    it("fills in a folder's path and a slash, for the documents in it", () => {
      const links = useDocumentLinks('s')
      const [folder] = links.suggest('notes', '', { folders: true })
      expect(links.completion(folder, '', { folders: true })).toBe('Notes/')
      expect(links.suggest('Notes/', '', { folders: true }).map(each => each.key)).toEqual(['cast'])
    })

    it('fills in nothing for a heading, or for a name a `#` or a bracket would cut short', () => {
      adding(
        { id: 'act', parentId: 'drafts', type: 'text', title: 'Act #2' },
        { id: 'draft', parentId: 'drafts', type: 'text', title: 'Scene [draft]' }
      )
      const links = useDocumentLinks('s')
      const [heading] = links.suggest('Cast list#cr', 'one')
      expect(links.completion(heading, 'one')).toBeNull()
      expect(links.completion(links.suggest('act', 'one')[0], 'one')).toBeNull()
      expect(links.completion(links.suggest('scene', 'one')[0], 'one')).toBeNull()
    })
  })

  describe('`##`', () => {
    const two = {
      id: 'two',
      parentId: 'drafts',
      type: 'text',
      title: 'Chapter 2',
      content: '# Crew quarters\n\n## Below the crew deck',
    }
    beforeEach(() => {
      two.content = '# Crew quarters\n\n## Below the crew deck'
      const all = [...docs, two]
      mockApi.get.mockImplementation(id => all.find(doc => doc.id === id) ?? null)
      mockApi.childrenOf.mockImplementation(parentId =>
        all.filter(doc => doc.parentId === parentId)
      )
    })

    it("offers every document's headings, the likeliest first, then in the outline's order", () => {
      const links = useDocumentLinks('s')
      expect(
        links.suggest('##crew', 'one').map(entry => [entry.title, entry.detail, entry.href])
      ).toEqual([
        ['Crew quarters', 'Chapter 2', 'Chapter%202.md#Crew%20quarters'],
        ['The crew', 'Cast list', '../Notes/Cast%20list.md#The%20crew'],
        ['Below the crew deck', 'Chapter 2', 'Chapter%202.md#Below%20the%20crew%20deck'],
      ])
      expect(links.suggest('##', 'one').map(entry => entry.title)).toEqual([
        'Cast list',
        'The crew',
        'The cook',
        'Crew quarters',
        'Below the crew deck',
      ])
      expect(links.suggest('##', 'one', { limit: 2 })).toHaveLength(2)
    })

    it('offers a heading once where a link to a later one would open the first', () => {
      two.content =
        '# Crew quarters\n\n## Initiative\n\n## initiative\n\n## Initiative!\n\n## Initiative order'
      const links = useDocumentLinks('s')
      expect(links.suggest('##init', 'one').map(entry => entry.key)).toEqual(['two#1', 'two#4'])
      expect(links.suggest('Chapter 2#init', 'one').map(entry => entry.title)).toEqual([
        'Initiative',
        'Initiative order',
      ])
    })

    it('links a heading of this document as its place in it', () => {
      const links = useDocumentLinks('s')
      expect(links.suggest('##cook', 'cast')[0]).toMatchObject({
        key: 'cast#2',
        href: '#The%20cook',
        heading: true,
      })
    })

    it('offers them in a chat, where a single `#` has no document to list', () => {
      const links = useDocumentLinks('s')
      expect(links.suggest('##cook', '')[0].href).toBe('Notes/Cast%20list.md#The%20cook')
      expect(links.suggest('#cook', '')).toEqual([])
    })

    it('reads a document again once its text has changed', () => {
      const links = useDocumentLinks('s')
      expect(links.suggest('##deck', 'one').map(entry => entry.title)).toEqual([
        'Below the crew deck',
      ])
      two.content = '# Crew quarters\n\n## The lower deck'
      expect(links.suggest('##deck', 'one').map(entry => entry.title)).toEqual(['The lower deck'])
    })
  })

  describe('chatLink', () => {
    it('writes a link the app copied as Markdown with the path the tools take', () => {
      const links = useDocumentLinks('s')
      expect(links.chatLink('/Notes/Cast%20list.md', 'Cast list')).toBe(
        '[Cast list](</Notes/Cast list>)'
      )
      expect(links.chatLink('/Notes/Cast%20list.md#The%20crew', 'the [crew]')).toBe(
        '[the \\[crew\\]](</Notes/Cast list#The crew>)'
      )
    })

    it('gives the path alone, as the tools and the commands take it', () => {
      const links = useDocumentLinks('s')
      expect(links.chatPath('/Notes/Cast%20list.md#The%20crew')).toBe('/Notes/Cast list#The crew')
    })

    it('writes a folder with a slash after it, as a listing does, for the model to list', () => {
      const links = useDocumentLinks('s')
      expect(links.chatPath('/Notes')).toBe('/Notes/')
      expect(links.chatLink('/Notes', 'Notes')).toBe('[Notes](</Notes/>)')
    })

    it('writes nothing for a link to no document, the project itself, or the web', () => {
      const links = useDocumentLinks('s')
      expect(links.chatLink('/Nowhere.md', 'x')).toBeNull()
      expect(links.chatLink('/', 'x')).toBeNull()
      expect(links.chatLink('https://example.com', 'x')).toBeNull()
    })
  })

  it('writes a link pasted with the app’s own address from where it is pasted', () => {
    const links = useDocumentLinks('s')
    expect(links.pastedHref(`${location.origin}/Notes/Cast%20list.md`, 'one')).toBe(
      '../Notes/Cast%20list.md'
    )
    expect(links.pastedHref(`${location.origin}/project/s`, 'one')).toBe(
      `${location.origin}/project/s`
    )
  })

  describe('onClick', () => {
    /** @param {string} href */
    const clickOn = href => {
      const anchor = document.createElement('a')
      anchor.setAttribute('href', href)
      anchor.textContent = 'a link'
      document.body.append(anchor)
      const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
      anchor.addEventListener('click', clicked => useDocumentLinks('s').onClick(clicked))
      anchor.dispatchEvent(event)
      anchor.remove()
      return event
    }

    it('opens a document a rendered link goes to, rather than letting the page go there', () => {
      const event = clickOn('Notes/Cast%20list.md')
      expect(event.defaultPrevented).toBe(true)
      expect(mockApi.open).toHaveBeenCalledWith('cast', { preview: true })
    })

    it('leaves a web link to the rest of the app', () => {
      const event = clickOn('https://example.com')
      expect(event.defaultPrevented).toBe(false)
      expect(mockApi.open).not.toHaveBeenCalled()
    })
  })
})
