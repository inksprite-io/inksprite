/**
 * @module composables/useCodeBlocks
 * @description Answers the buttons in a code block's bar, wherever a block
 * is drawn: in the editor, a chat, or a file's text (see
 * `utils/codeBlocks.js`), and has every block wrap its lines or not, as the
 * app's state says.
 */

import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useApplicationState } from './useApplicationState.js'
import { useToast } from './useToast.js'
import {
  codeButtonAt,
  codeFor,
  isWrapButton,
  keepWhereItWas,
  showCopied,
  showWrapping,
} from '@/utils/codeBlocks.js'

/**
 * For as long as the component using it is mounted, a click on a code
 * block's Wrap lines button wraps every block's lines or stops wrapping
 * them, and one on its Copy button puts its code on the clipboard. Quietly,
 * past the Copy button's tick: only a copy that could not be made is worth a
 * word.
 */
export function useCodeBlocks() {
  const toast = useToast()
  const { wrapCode, setWrapCode } = useApplicationState()

  watch(wrapCode, showWrapping, { immediate: true })

  /** @param {MouseEvent} event */
  const onClick = async event => {
    const button = codeButtonAt(event)
    if (!button) return
    if (isWrapButton(button)) {
      // Every block above it changes height too: it stays where it was pressed.
      const top = button.getBoundingClientRect().top
      const on = !wrapCode.value
      showWrapping(on)
      setWrapCode(on)
      return keepWhereItWas(button, top)
    }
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
