/**
 * @module composables/useOpenDocumentDialog
 * @description Where Open document, the table of the project's documents,
 * is opened from anywhere in the writer: Command-O, from the desktop app's
 * File menu or in a browser from the page (`useMenuCommands`).
 *
 * One state for the app: every caller shares it.
 */

import { ref } from 'vue'

const visible = ref(false)

/**
 * @returns {{
 *   visible: import('vue').Ref<boolean>,
 *   open: () => void,
 * }}
 */
export function useOpenDocumentDialog() {
  const open = () => {
    visible.value = true
  }

  return { visible, open }
}
