/**
 * @module files/icon
 * @description What a document that is not a folder is drawn as, wherever
 * documents are listed: a page, or the kind of file it is.
 */

import { isSourceFile } from '@/source/tree.js'
import { EPUB_MIME } from './inspect.js'

/** @typedef {import('@/types/models.js').Document} Document */

/**
 * The icon's classes.
 *
 * @param {(id: string) => Document|null|undefined} get - A document by id
 * @param {Document|null|undefined} document
 * @returns {string}
 */
export function leafIcon(get, document) {
  const mime = document?.mime || ''
  if (document?.type !== 'file') return 'pi pi-file'
  if (mime === 'application/pdf') return 'pi pi-file-pdf'
  if (mime.startsWith('image/')) return 'pi pi-image'
  if (mime === EPUB_MIME) return 'pi pi-book'
  if (isSourceFile(get, document)) return 'pi pi-code'
  return 'pi pi-file'
}
