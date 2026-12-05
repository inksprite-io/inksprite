/**
 * @module composables/useCodeCopy
 * @description Answers a code block's Copy button, wherever one is drawn: in
 * the editor, a chat, or a file's text (see `utils/codeCopy.js`).
 */

import { onBeforeUnmount, onMounted } from 'vue'
import { useToast } from './useToast.js'
import { codeFor, copyButtonAt, showCopied } from '@/utils/codeCopy.js'

/**
 * For as long as the component using it is mounted, a click on a code
 * block's Copy button puts the block's code on the clipboard. Quietly, past
 * the button's tick: only a copy that could not be made is worth a word.
 */
export function useCodeCopy() {
  const toast = useToast()

  /** @param {MouseEvent} event */
  const onClick = async event => {
    const button = copyButtonAt(event)
    const code = button && codeFor(button)
    if (!button || code === null) return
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
