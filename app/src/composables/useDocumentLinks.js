/* global Element */
/**
 * @module composables/useDocumentLinks
 * @description Links between a project's documents, followed and made.
 *
 * A link to another document opens it in a tab, as picking it in the outline
 * does; a link to anywhere else opens outside the app, as before. Following
 * one is the editor's Mod-click and its link popover, and a click on a link
 * in a chat. Making one is the link field: a path, a link as it is written,
 * or the name of a document, becomes the link from the document it goes in.
 * Copied, a link goes as a path from the top of the project, and pasted it
 * is written from the document it lands in. See `utils/documentLinks.js`
 * for how a link is written and read.
 */

import { openUrl } from '@/platform/open.js'
import { headingsIn } from '@/editor/headings.js'
import { normalizeHref } from '@/editor/links.js'
import { parseMarkdown } from '@/editor/markdown.js'
import { rootIdFor } from '@/stores/migrations/projectTree.js'
import {
  documentNamed,
  headingHref,
  headingSlug,
  headingOf,
  hrefFor,
  isDocumentHref,
  ownHref,
  projectHref,
  resolveLink,
} from '@/utils/documentLinks.js'
import { pictureOf } from '@/utils/pictures.js'
import { useDocuments } from './useDocuments.js'
import { useEditor } from './useEditor.js'
import { usePictures } from './usePictures.js'
import { useEditorRequest } from './useEditorRequest.js'

/** @typedef {import('@/types/models.js').Document} Document */

/**
 * A document, or a heading in one, that a link can be made to: what the
 * link field and `[[` offer as the writer types.
 *
 * @typedef {Object} LinkSuggestion
 * @property {string} key
 * @property {string} title - The document's name, or the heading's words
 * @property {string} detail - Where it is: the folders above the document,
 *   or the document the heading is in
 * @property {string} href - The link, from the document it goes in
 * @property {boolean} [heading]
 * @property {boolean} [folder]
 * @property {number} [words] - How long the document is, where that is asked
 */

/**
 * How many a list of suggestions holds at most. It scrolls, so every match
 * of a name is there to be reached: the eleventh greeting of a card as well
 * as the first. A limit all the same, for a project holding a repository.
 */
export const SUGGESTIONS_MOST = 200

/**
 * The words of the documents' headings as last read, by document, with the
 * text they were read from: `##` reads every document's, and parsing a long
 * one takes a while.
 *
 * @type {Map<string, {content: string, titles: string[]}>}
 */
const headingsRead = new Map()

/**
 * How near words are to what was typed: 0 the same, 1 starting so, 2 with a
 * word in them starting so, 3 with it anywhere in them; -1 not at all. 0 for
 * nothing typed.
 *
 * @param {string} words - In lower case
 * @param {string} wanted - In lower case
 * @returns {number}
 */
function nearness(words, wanted) {
  if (!wanted || words === wanted) return 0
  if (words.startsWith(wanted)) return 1
  if (words.split(/\s+/).some(word => word.startsWith(wanted))) return 2
  return words.includes(wanted) ? 3 : -1
}

/**
 * @param {string} storyId
 * @returns {{
 *   open: (href: string, fromId?: string|null) => void,
 *   target: (href: string, fromId?: string|null) => Document|null,
 *   addressFor: (input: string, fromId: string) => string,
 *   copiedHref: (href: string, fromId: string) => string,
 *   pastedHref: (href: string, toId: string) => string,
 *   suggest: (query: string, fromId: string, options?: {limit?: number, folders?: boolean, words?: boolean}) => LinkSuggestion[],
 *   completion: (entry: LinkSuggestion, fromId: string, options?: {folders?: boolean}) => string|null,
 *   chatLink: (href: string, words: string) => string|null,
 *   chatPath: (href: string) => string|null,
 *   onClick: (event: MouseEvent) => void,
 * }}
 */
export function useDocumentLinks(storyId) {
  const api = useDocuments(storyId)
  const editor = useEditor()
  const editorRequest = useEditorRequest()

  /** @type {import('@/utils/documentLinks.js').LinkTree} */
  const tree = { get: api.get, childrenOf: api.childrenOf, rootId: rootIdFor(storyId) }

  /**
   * The document a link goes to, if it goes to one that is there.
   * @param {string} href
   * @param {string|null} [fromId] - The document the link is in
   * @returns {Document|null}
   */
  const target = (href, fromId) => resolveLink(tree, href, fromId)

  /** @param {string} href @returns {string} Its `#…`, or nothing */
  const fragmentOf = href => /#.*$/s.exec(href)?.[0] ?? ''

  /**
   * Follow a link: a document opens in a tab, and the editor with it, and a
   * document's own picture at its own size; a web or mail address opens
   * outside the app. A link to a folder, or to nothing, does nothing.
   * @param {string} href
   * @param {string|null} [fromId] - The document the link is in
   */
  const open = (href, fromId) => {
    if (!isDocumentHref(href)) {
      openUrl(href)
      return
    }
    if (pictureOf(href)) {
      usePictures(storyId).open(href, fromId)
      return
    }
    const document = target(href, fromId)
    if (!document || document.type === 'folder') return
    api.open(document.id, { preview: true })
    const heading = headingOf(href)
    if (heading && document.type === 'text') editorRequest.goToHeading(document.id, heading)
    editorRequest.show()
  }

  /**
   * What the link field's text becomes as a link in a document. A document
   * it names, by a path from either end or by its name alone, is linked as
   * links are written; a relative path that names nothing is kept as typed;
   * anything else is a web or mail address.
   * @param {string} input
   * @param {string} fromId - The document the link goes in
   * @returns {string}
   */
  const addressFor = (input, fromId) => {
    const text = input.trim()
    if (!isDocumentHref(text)) return normalizeHref(text)
    const found = target(text, fromId) || (text.includes('/') ? null : documentNamed(tree, text))
    if (found) return hrefFor(tree, fromId, found.id) + fragmentOf(text)
    if (/^\.{0,2}\//.test(text)) return text.replace(/\s/g, '%20')
    return normalizeHref(text)
  }

  /**
   * A link as the clipboard carries it: to a document, from the top of the
   * project, so that it goes to the same one pasted anywhere; anything else,
   * and a document's own picture, which is found by its id, as it is.
   *
   * @param {string} href
   * @param {string} fromId - The document it is copied from
   * @returns {string}
   */
  const copiedHref = (href, fromId) => {
    if (!isDocumentHref(href) || pictureOf(href)) return href
    const document = target(href, fromId)
    return document ? projectHref(tree, document.id) + fragmentOf(href) : href
  }

  /**
   * A link from the clipboard, written from the document it is pasted into,
   * with the app's own address taken off where a browser put it on. One that
   * names no document stays as it came, and still goes to it from the top.
   *
   * @param {string} pasted
   * @param {string} toId - The document it is pasted into
   * @returns {string}
   */
  const pastedHref = (pasted, toId) => {
    const href = ownHref(pasted)
    if (!href.trim().startsWith('/') || !isDocumentHref(href)) return pasted
    const document = target(href, toId)
    if (!document) return pasted
    // A link to the document it is in is its place in it, as it was written.
    if (document.id === toId && fragmentOf(href)) return fragmentOf(href)
    return hrefFor(tree, toId, document.id) + fragmentOf(href)
  }

  /**
   * For a click in Markdown the app rendered, such as a chat: a link to a
   * document opens it here, where the page would otherwise go to it and
   * leave the app.
   * @param {MouseEvent} event
   */
  const onClick = event => {
    if (event.defaultPrevented || event.button !== 0) return
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!anchor || /** @type {HTMLElement} */ (anchor).isContentEditable) return
    const href = anchor.getAttribute('href') || ''
    if (!isDocumentHref(href)) return
    event.preventDefault()
    open(href)
  }

  /**
   * The words of a document's headings, in order: as the editor has it, if
   * it is open, or as it was last saved.
   * @param {string} documentId
   * @returns {string[]}
   */
  const headingsOf = documentId => {
    if (api.get(documentId)?.type !== 'text' || api.isPlain(documentId)) return []
    const open = editor.stateOf(documentId)?.doc
    if (open) return headingsIn(open).map(heading => heading.title)
    const content = api.currentContent(documentId)
    const read = headingsRead.get(documentId)
    if (read?.content === content) return read.titles
    const titles = headingsIn(parseMarkdown(content)).map(heading => heading.title)
    headingsRead.set(documentId, { content, titles })
    return titles
  }

  /**
   * The project's documents a name could be, the likeliest first: named so,
   * or with that path, then a name starting so, then a word in it, then
   * anywhere in its name or its path. Folders aside, as a link to one goes
   * nowhere, unless they are asked for: a chat's message may name one for
   * the model to list. Every document, in the outline's order, for no name.
   * @param {string} name
   * @param {boolean} [folders]
   * @returns {Document[]}
   */
  const documentsLike = (name, folders = false) => {
    const wanted = name.trim().toLowerCase()
    /**
     * @param {Document} document
     * @returns {number} How near it is, 0 the nearest; -1 for not at all
     */
    const rankOf = document => {
      const rank = nearness(api.displayTitle(document).toLowerCase(), wanted)
      if (rank >= 0) return rank
      const path = api.pathOf(document.id).toLowerCase()
      return path === wanted ? 0 : path.includes(wanted) ? 4 : -1
    }
    /** @type {Array<{document: Document, rank: number, order: number}>} */
    const found = []
    /** @param {string} parentId */
    const visit = parentId => {
      for (const child of api.childrenOf(parentId)) {
        if (folders || child.type !== 'folder') {
          const rank = rankOf(child)
          if (rank >= 0) found.push({ document: child, rank, order: found.length })
        }
        visit(child.id)
      }
    }
    visit(tree.rootId)
    return found.sort((a, b) => a.rank - b.rank || a.order - b.order).map(each => each.document)
  }

  /**
   * The headings of a document a link can go to, each with which of its
   * headings it is: one a link would take for an earlier one, with the same
   * words or slug, left out.
   * @param {string} documentId
   * @returns {Array<{words: string, at: number}>}
   */
  const headingsToLink = documentId => {
    const seen = new Set()
    return headingsOf(documentId).flatMap((words, at) => {
      const slug = headingSlug(words)
      if (seen.has(slug)) return []
      seen.add(slug)
      return [{ words, at }]
    })
  }

  /**
   * A heading as a suggestion.
   * @param {Document} document - The one it is in
   * @param {string} words - Its
   * @param {number} at - Which of the document's headings it is
   * @param {string} fromId - The document the link goes in
   * @returns {LinkSuggestion}
   */
  const headingEntry = (document, words, at, fromId) => ({
    key: `${document.id}#${at}`,
    title: words,
    detail: api.displayTitle(document),
    href: (document.id === fromId ? '' : hrefFor(tree, fromId, document.id)) + headingHref(words),
    heading: true,
  })

  /**
   * The headings of every document that words could be, the likeliest
   * first, and in the outline's order and each document's among those as
   * likely: what `##` lists.
   * @param {string} wanted - In lower case
   * @param {string} fromId - The document the link goes in
   * @param {number} limit
   * @returns {LinkSuggestion[]}
   */
  const headingsLike = (wanted, fromId, limit) => {
    /** @type {Array<{document: Document, words: string, at: number, rank: number, order: number}>} */
    const found = []
    /** @param {string} parentId */
    const visit = parentId => {
      for (const child of api.childrenOf(parentId)) {
        for (const { words, at } of headingsToLink(child.id)) {
          const rank = nearness(words.toLowerCase(), wanted)
          if (rank >= 0) found.push({ document: child, words, at, rank, order: found.length })
        }
        visit(child.id)
      }
    }
    visit(tree.rootId)
    return found
      .sort((a, b) => a.rank - b.rank || a.order - b.order)
      .slice(0, limit)
      .map(({ document, words, at }) => headingEntry(document, words, at, fromId))
  }

  /**
   * What a link could go to, for what the writer has typed: the documents
   * it could name, or after a `#` the headings of the document named before
   * it, or of this one with nothing before it, or after `##` with nothing
   * before it every document's.
   * @param {string} query
   * @param {string} fromId - The document the link goes in
   * @param {{limit?: number, folders?: boolean, words?: boolean}} [options] -
   *   `folders` lists folders among the documents; `words` says how long each
   *   document is, for one about to be attached whole
   * @returns {LinkSuggestion[]}
   */
  const suggest = (
    query,
    fromId,
    { limit = SUGGESTIONS_MOST, folders = false, words = false } = {}
  ) => {
    if (query.startsWith('##'))
      return headingsLike(query.slice(2).trim().toLowerCase(), fromId, limit)
    const hash = query.indexOf('#')
    if (hash < 0) {
      return documentsLike(query, folders)
        .slice(0, limit)
        .map(document => ({
          key: document.id,
          title: api.displayTitle(document),
          detail: api.titlesOf(document.id).slice(0, -1).join(' / '),
          href: hrefFor(tree, fromId, document.id),
          ...(document.type === 'folder' ? { folder: true } : {}),
          ...(words && document.type !== 'folder' ? { words: document.wordCount || 0 } : {}),
        }))
    }
    const name = query.slice(0, hash).trim()
    const wanted = query
      .slice(hash + 1)
      .trim()
      .toLowerCase()
    const document = name ? documentsLike(name)[0] : api.get(fromId)
    if (!document) return []
    return headingsToLink(document.id)
      .filter(({ words }) => !wanted || words.toLowerCase().includes(wanted))
      .slice(0, limit)
      .map(({ words, at }) => headingEntry(document, words, at, fromId))
  }

  /**
   * What Tab fills in for one of the suggestions, in place of the name typed,
   * to go on from it: a document's name, for a `#` and one of its headings
   * after it, or its path where its name alone would bring up another first;
   * a folder's path and a slash, for the documents in it. Null for a heading,
   * which has nothing after it, and for a name a `#` or a bracket in it would
   * cut short.
   * @param {LinkSuggestion} entry
   * @param {string} fromId - The document the link goes in, as for `suggest`
   * @param {{folders?: boolean}} [options] - As for `suggest`
   * @returns {string|null}
   */
  const completion = (entry, fromId, { folders = false } = {}) => {
    const document = entry.heading ? null : target(entry.href, fromId)
    if (!document) return null
    const title = api.displayTitle(document)
    const name =
      document.type === 'folder'
        ? `${api.pathOf(document.id)}/`
        : documentsLike(title, folders)[0]?.id === document.id
          ? title
          : api.pathOf(document.id)
    return /[[\]#\n]/.test(name) ? null : name
  }

  /**
   * A link to a document as a chat's message holds it, pasted or dropped
   * there: Markdown, its words and the document's path from the top of the
   * project as the document tools take it, which both the writer and the
   * model can read. A folder's too, for the model to list. Null for a link
   * to nothing of the project's.
   * @param {string} href - From the top of the project, as the clipboard has it
   * @param {string} words
   * @returns {string|null}
   */
  const chatLink = (href, words) => {
    const path = chatPath(href)
    const document = path ? target(href) : null
    if (!path || !document) return null
    const heading = document.type === 'folder' ? null : headingOf(href)
    const text = (words || heading || api.displayTitle(document)).replace(/[[\]\\]/g, '\\$&')
    return `[${text}](<${path.replace(/[<>\\]/g, '\\$&')}>)`
  }

  /**
   * A link to a document as the path the document tools take, and a chat's
   * commands, from the top of the project: `/Notes/Cast list`, its heading
   * after a `#`; a folder's ends in a slash, `/Notes/`, as a listing writes
   * one. Null for a link to nothing of the project's.
   * @param {string} href - From the top of the project
   * @returns {string|null}
   */
  const chatPath = href => {
    if (!href.trim().startsWith('/') || !isDocumentHref(href) || pictureOf(href)) return null
    const document = target(href)
    if (!document || document.id === tree.rootId) return null
    if (document.type === 'folder') return `/${api.pathOf(document.id)}/`
    const heading = headingOf(href)
    return `/${api.pathOf(document.id)}${heading ? `#${heading}` : ''}`
  }

  return {
    open,
    target,
    addressFor,
    copiedHref,
    pastedHref,
    suggest,
    completion,
    chatLink,
    chatPath,
    onClick,
  }
}
