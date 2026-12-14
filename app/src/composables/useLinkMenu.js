import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { useDocumentLinks } from './useDocumentLinks.js'

/**
 * @module composables/useLinkMenu
 * @description The documents `[[` opens a list of in a message field, the
 * chat's box or a message being edited, and `@`, which attaches the one
 * picked (ai/context/attachments.js).
 *
 * As in a document (`editor/linkPicker`): typing `[[` lists the project's
 * documents, which narrow as a name is typed after it, and a `#` goes on to
 * a document's headings, as `[[##` does to every document's (`[[#` lists
 * nothing in a message, which is no document's). Enter puts in the one
 * highlighted in place of the `[[` and what was typed, as the message holds
 * a link (`chatLink`). Tab fills in its name instead, with the list still
 * open, for a `#` and a heading after it, or a folder's and one of its
 * documents; a heading, which nothing comes after, Tab puts in as Enter
 * does, and so too with `@`.
 * Escape puts the list away until the `[[` is typed again. Its keys are the
 * field's own while it is open, as the command menu's are (`useCommandMenu`).
 */

/** @typedef {import('./useDocumentLinks.js').LinkSuggestion} LinkSuggestion */

/** `[[` and a name not yet closed, at the end of the text before the caret. */
const OPENED = /\[\[([^[\]\n]*)$/

/**
 * `@` and a name, at the end of the text before the caret: at the start of a
 * word, so an address is not one, and with the name begun straight after it
 * or not at all, so an `@` on its own between words is not one either.
 */
const ATTACHING = /(?:^|[\s(])@((?:[^\s@[\]][^@[\]\n]{0,60})?)$/

/**
 * The `[[` the caret is after in a text, and what has been typed since; or
 * the `@`, which attaches the document picked.
 *
 * @param {string} text
 * @param {number} caret
 * @returns {{start: number, query: string, attach?: true}|null}
 */
export function linkAtCaret(text, caret) {
  const before = text.slice(0, caret)
  const found = OPENED.exec(before)
  if (found) return { start: caret - found[0].length, query: found[1] }
  const attaching = ATTACHING.exec(before)
  return attaching
    ? { start: caret - attaching[1].length - 1, query: attaching[1], attach: true }
    : null
}

/**
 * The menu for one message field.
 *
 * @param {import('vue').Ref<HTMLTextAreaElement|null>} field - The textarea
 * @param {import('vue').Ref<string>} draft - What it holds
 * @param {Object} options
 * @param {(query: string, attach?: true) => LinkSuggestion[]} options.suggest -
 *   What a name could be, to link to or to attach
 * @param {(entry: LinkSuggestion, before: string, attach?: true) => string|null} options.textFor -
 *   What goes in for the one picked, given the draft before the `[[` or `@`
 * @param {(entry: LinkSuggestion) => string|null} [options.complete] - What
 *   Tab fills in after the `[[` for the one highlighted; null to put it in
 * @returns {{
 *   open: import('vue').ComputedRef<boolean>,
 *   entries: import('vue').ComputedRef<LinkSuggestion[]>,
 *   active: import('vue').Ref<number>,
 *   pick: (index: number) => Promise<void>,
 *   onKeydown: (event: KeyboardEvent) => void,
 * }}
 */
export function useLinkMenu(field, draft, { suggest, textFor, complete }) {
  /** Where the caret is, or null while the field is not focused or holds a selection. */
  const caret = ref(/** @type {number|null} */ (null))
  /** Where the `[[` Escape put the list away for starts. */
  const shut = ref(/** @type {number|null} */ (null))
  const active = ref(0)

  const spot = computed(() => (caret.value === null ? null : linkAtCaret(draft.value, caret.value)))
  const entries = computed(() => {
    const at = spot.value
    if (!at) return []
    return at.attach ? suggest(at.query, true) : suggest(at.query)
  })
  const open = computed(
    () => !!spot.value && entries.value.length > 0 && shut.value !== spot.value.start
  )

  watch(spot, at => {
    if (!at || at.start !== shut.value) shut.value = null
  })
  watch(
    () => spot.value && `${spot.value.start}:${spot.value.query}`,
    () => (active.value = 0)
  )

  /** Read the caret off the field, after anything that could have moved it. */
  const track = () => {
    const el = field.value
    caret.value =
      el && document.activeElement === el && el.selectionStart === el.selectionEnd
        ? el.selectionStart
        : null
  }
  const leave = () => (caret.value = null)

  const MOVES = ['input', 'click', 'keyup', 'focus', 'select']

  watch(
    field,
    (el, was) => {
      for (const type of MOVES) was?.removeEventListener(type, track)
      was?.removeEventListener('blur', leave)
      for (const type of MOVES) el?.addEventListener(type, track)
      el?.addEventListener('blur', leave)
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    const el = field.value
    for (const type of MOVES) el?.removeEventListener(type, track)
    el?.removeEventListener('blur', leave)
  })

  /**
   * Put text in place of the draft's from a place up to the caret, and the
   * caret after it.
   *
   * @param {number} from
   * @param {string} text
   */
  const put = async (from, text) => {
    const end = caret.value
    if (end === null) return
    const to = from + text.length
    draft.value = draft.value.slice(0, from) + text + draft.value.slice(end)
    caret.value = to

    await nextTick()
    const el = field.value
    if (!el) return
    el.focus()
    el.setSelectionRange(to, to)
  }

  /**
   * Put the one picked in place of the `[[` and what was typed, and the
   * caret after it.
   *
   * @param {number} index - Which of the entries
   */
  const pick = async index => {
    const at = spot.value
    const entry = entries.value[index]
    if (!at || !entry || caret.value === null) return
    const before = draft.value.slice(0, at.start)
    const link = at.attach ? textFor(entry, before, true) : textFor(entry, before)
    if (link) await put(at.start, link)
  }

  /**
   * Tab: the name of the one highlighted in place of what was typed after
   * the `[[`, the list left open; or, with no name to fill in, it put in.
   */
  const fill = () => {
    const at = spot.value
    const entry = entries.value[active.value]
    const name = at && entry && !at.attach ? complete?.(entry) : null
    if (at && name) put(at.start + 2, name)
    else pick(active.value)
  }

  /** @param {KeyboardEvent} event */
  const onKeydown = event => {
    if (!open.value || event.target !== field.value || event.isComposing) return
    const count = entries.value.length
    switch (event.key) {
      case 'ArrowDown':
        active.value = (active.value + 1) % count
        break
      case 'ArrowUp':
        active.value = (active.value - 1 + count) % count
        break
      case 'Tab':
        if (event.shiftKey) return
        fill()
        break
      case 'Enter':
        if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return
        pick(active.value)
        break
      case 'Escape':
        shut.value = /** @type {NonNullable<typeof spot.value>} */ (spot.value).start
        break
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  return { open, entries, active, pick, onKeydown }
}

/** @param {string} before - A message, or as much of it as comes before something */
const commanding = before => /^\s*\//.test(before)

/**
 * The menu for a field a chat's message is written in: the box, or a message
 * being edited. `[[` opens the documents and folders a link could go to, put
 * in as a pasted link is, or as the path alone after a command; Tab fills in
 * a document's name, or its path where another goes by it, or a folder's
 * path, to go on to a heading or into the folder. `@` opens the
 * documents alone, and the one picked is attached: its link with the `@`
 * before it. Not in a command, which takes a path, nor where nothing is
 * attached, as in what the model said.
 *
 * @param {string} storyId
 * @param {import('vue').Ref<HTMLTextAreaElement|null>} field - The textarea
 * @param {import('vue').Ref<string>} draft - What it holds
 * @param {Object} [options]
 * @param {boolean} [options.attach] - Whether `@` attaches here
 * @returns {ReturnType<typeof useLinkMenu>}
 */
export function useMessageLinks(storyId, field, draft, { attach: attaches = true } = {}) {
  const documentLinks = useDocumentLinks(storyId)
  return useLinkMenu(field, draft, {
    suggest: (query, attach) => {
      if (!attach) return documentLinks.suggest(query, '', { folders: true })
      // With how long each is, since the whole of it goes to the model.
      return !attaches || query.includes('#') || commanding(draft.value)
        ? []
        : documentLinks.suggest(query, '', { words: true })
    },
    textFor: (entry, before, attach) => {
      if (commanding(before)) return documentLinks.chatPath(`/${entry.href}`)?.slice(1) ?? null
      const link = documentLinks.chatLink(`/${entry.href}`, entry.title)
      return link && attach ? `@${link}` : link
    },
    complete: entry => documentLinks.completion(entry, '', { folders: true }),
  })
}
