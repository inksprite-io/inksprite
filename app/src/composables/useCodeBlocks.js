/**
 * @module composables/useCodeBlocks
 * @description Answers the buttons in a code block's bar, wherever a block
 * is drawn: in the editor, a chat, or a file's text (see
 * `utils/codeBlocks.js`).
 */

import { onBeforeUnmount, onMounted } from 'vue'
import { useToast } from './useToast.js'
import { codeButtonAt, codeFor, isWrapButton, showCopied, toggleWrap } from '@/utils/codeBlocks.js'

/**
 * For as long as the component using it is mounted, a click on a code
 * block's Wrap lines button wraps its lines or stops wrapping them, and one
 * on its Copy button puts its code on the clipboard. Quietly, past the Copy
 * button's tick: only a copy that could not be made is worth a word.
 */
export function useCodeBlocks() {
  const toast = useToast()

  /** @param {MouseEvent} event */
  const onClick = async event => {
    const button = codeButtonAt(event)
    if (!button) return
    if (isWrapButton(button)) return toggleWrap(button)
    const code = codeFor(button)
    if (code === null) return
    try {
      await navigator.clipboard.writeText(code)
      showCopied(button)
    } catch (error) {
      console.error('Failed to copy code:', error)
      toast.error('Could not copy the code. The browser did not allow it here.')
    }
  }

  onMounted(() => document.addEventListener('click', onClick))
  onBeforeUnmount(() => document.removeEventListener('click', onClick))
}
