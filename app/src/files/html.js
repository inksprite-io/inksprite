/* global DOMParser */
/**
 * @module files/html
 * @description The text of a web page, without the page.
 *
 * A saved article is mostly not the article: stylesheets, scripts, the
 * navigation, the comment form. What a model should read is the words — with
 * a line break where the page had one, so paragraphs and headings stay
 * paragraphs and headings. What the viewer shows is the same article as
 * markdown, its headings, lists, emphasis and links kept (`markdownOfHtml`),
 * which is also how a Word file's HTML becomes a document.
 */

import { DOMParser as ProseMirrorDOMParser } from 'prosemirror-model'
import { schema } from '@/editor/schema.js'
import { serializeMarkdown } from '@/editor/markdown.js'

/** What is dropped whole: it is never the article. */
export const DROPPED = 'script, style, noscript, template, svg, iframe, nav, header, footer, form'

/**
 * What is dropped besides, for reading: anything that would load or play.
 * A page's pictures (`img`) go too, unless they were made from the file.
 */
const UNSHOWN = 'picture, video, audio, object, embed, canvas, math'

/** Where a link to another site may point. */
const LINKED = /^(https?|mailto):/i

/** Elements that begin and end a line of their own. */
const BLOCKS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'li',
  'main',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
])

/**
 * The words of a page, one block to a line.
 *
 * Without a DOM to parse with — under Node, outside the tests — the source is
 * handed back as it is, which is still text.
 *
 * @param {string} source - The HTML
 * @returns {string}
 */
export function textOfHtml(source) {
  if (typeof DOMParser === 'undefined') return source
  const document = new DOMParser().parseFromString(source, 'text/html')
  for (const node of document.querySelectorAll(DROPPED)) node.remove()

  const title = document.querySelector('title')?.textContent?.trim()
  for (const node of document.querySelectorAll('title')) node.remove()
  /** @type {string[]} */
  const parts = []
  walk(document.body || document.documentElement, parts)

  const body = parts
    .join('')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return title && !body.startsWith(title) ? `${title}\n\n${body}` : body
}

/**
 * @param {Node} node
 * @param {string[]} parts
 */
function walk(node, parts) {
  if (node.nodeType === 3) {
    parts.push(node.nodeValue || '')
    return
  }
  if (node.nodeType !== 1) return
  const name = /** @type {Element} */ (node).tagName.toLowerCase()
  const block = BLOCKS.has(name)
  if (block) parts.push('\n')
  if (name === 'pre') {
    parts.push(node.textContent || '')
  } else {
    for (const child of node.childNodes) walk(child, parts)
  }
  if (block) parts.push('\n')
}

/**
 * A page without its head, which is links to stylesheets and fonts a parser
 * may go and fetch. Found from the front, once: a pattern that looked for
 * the head's end from each `<head` went over the rest of the page for every
 * one that had no end.
 *
 * @param {string} source - The HTML
 * @returns {string}
 */
export function withoutHead(source) {
  const open = /<head\b/i.exec(source)
  if (!open) return source
  const close = /<\/head>/gi
  close.lastIndex = open.index
  return close.exec(source) ? source.slice(0, open.index) + source.slice(close.lastIndex) : source
}

/**
 * A page as markdown, for reading: the article's blocks, emphasis, lists,
 * tables and links, read through the editor's schema as a paste is, so the
 * schema decides what comes through and the rest is left out.
 *
 * Nothing of the page runs or loads. Its head goes before it is parsed, as
 * a parser may fetch what a head links to; scripts, frames and pictures are
 * dropped with the rest of `DROPPED`; and what comes out is markdown, which
 * is rendered as the app renders any (`utils/markdown.js`). A link to
 * another site stays a link. One within the page or its own site is its
 * words: there is no site here for it to go to.
 *
 * Pictures go too, but where they were made from the file itself, as a Word
 * file's are, and say so (`pictures`): each `img` then stands for one of the
 * file's own, and is kept as a picture.
 *
 * @param {string} source - The HTML
 * @param {{pictures?: boolean}} [options]
 * @returns {string}
 */
export function markdownOfHtml(source, { pictures = false } = {}) {
  const body = withoutHead(source)
  const page = new DOMParser().parseFromString(body, 'text/html')
  const dropped = pictures ? `${DROPPED}, ${UNSHOWN}` : `${DROPPED}, ${UNSHOWN}, img`
  for (const node of page.querySelectorAll(dropped)) node.remove()
  for (const link of page.querySelectorAll('a')) {
    if (!LINKED.test(link.getAttribute('href')?.trim() || '')) link.replaceWith(...link.childNodes)
  }
  return markdownOfPage(page.body)
}

/** What names a comment or a suggestion on the clipboard, as the editor's own copy writes them. */
const THREAD_ATTRIBUTES = ['data-comment-id', 'data-suggestion-id', 'data-suggestion']

/**
 * A page from outside as Markdown, read with the editor's schema. What names
 * a comment or a suggestion comes off it first. Only the editor's own copy
 * writes those, for its own paste to read, which keeps one only where the
 * document has its thread. A page has no thread here, and one that carried
 * the attributes (a site's `data-comment-id` on its readers' comments, say)
 * would be read as text with comments and changes on it.
 *
 * @param {Element} root - The part of the page to read, cleaned of what is not its text
 * @returns {string}
 */
export function markdownOfPage(root) {
  // What is inside the root: the parser reads a root's children, never the root.
  for (const node of root.querySelectorAll(`[${THREAD_ATTRIBUTES.join('], [')}]`)) {
    for (const name of THREAD_ATTRIBUTES) node.removeAttribute(name)
  }
  return serializeMarkdown(ProseMirrorDOMParser.fromSchema(schema).parse(root)).trim()
}
