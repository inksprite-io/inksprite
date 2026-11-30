/**
 * @module platform
 * @description What differs between the app in a browser and the app in its
 * desktop window.
 *
 * The desktop app is the same build in a window of its own (Electron, in
 * `app/electron/`). Most of the app cannot tell the difference and should
 * not have to. What can is gathered here, behind functions that do the right
 * thing in either place, so the rest of the app asks for a request or a
 * sign-in rather than for a platform.
 *
 * - **desktop** - Whether the app is in its desktop window, and the bridge
 *   to the native side there
 * - **fetch** - Requests to servers: the page's own in a browser, made from
 *   the native side in the desktop app, where no server can refuse them for
 *   their origin
 * - **signIn** - Where a sign-in comes back to, and, in the desktop window,
 *   a sign-in in the system browser, waited for on localhost
 * - **updates** - In the desktop app, an update looked for and downloaded,
 *   and installed when the writer restarts into it
 * - **serviceWorker** - In a browser, the service worker that keeps the
 *   app's files, so that it opens offline, and the new builds it fetches,
 *   which the page reloads into
 * - **diagramChunks** - For the build, not the app: which of its scripts
 *   only a diagram needs, which the service worker leaves out of what it
 *   keeps up front
 * - **open** - Links to other sites, opened in a new tab in a browser and in
 *   the system browser from the desktop window, never in the app's own place
 * - **library** - In the desktop app, the folder the projects are kept in, and
 *   its files, for `storage/library.js`
 * - **persistence** - Asking the browser to keep the page's data, and what
 *   the writer is told about how long it will
 * - **settingsFile** - In the desktop app, the settings file a script may
 *   leave in the app's data folder for it to import as it opens
 * - **closing** - In the desktop app, saving before the window closes or the
 *   app quits
 * - **windows** - The app open in more than one window or tab: a project in
 *   one at a time, and what the windows tell each other they changed
 * - **python** - In the desktop app, Python for the model to run code in, a
 *   session for each chat, fenced from the writer's data and the network
 * - **apps** - In the desktop app, the other apps on the computer let into
 *   the writer's projects: their connections and the server they come in
 *   by, kept by the native side, this window answering what one asks, what
 *   each last had of a document, and a file made ready for one to fetch
 * - **exportFolder** - In the desktop app, a project or a folder exported to
 *   a folder the writer chooses, rather than downloaded as a zip
 * - **printing** - In the desktop app, a document saved as a PDF where the
 *   writer says, rather than through the print dialog
 * - **menu** - In the desktop app, what its menu asks of the page: the keys a
 *   browser keeps for its own tabs, for the app's documents and chats; and
 *   what the page tells it to hold, a new chat and the terminals, as the
 *   settings decide
 * - **terminal** - In the desktop app, terminals: one made in a project,
 *   listed and ended, what passes between the page and the frame of another
 *   origin that alone types into its shell, and the app's keys for them,
 *   which the frame hands the page
 *
 * Design: `.llm/desktop_design.md`.
 *
 * @example
 * import { fetch } from '@/platform/fetch.js'
 *
 * const response = await fetch(`${endpoint}/models`, { signal })
 */

export { isDesktop } from './desktop.js'
export { fetch } from './fetch.js'
export { SIGN_IN_PORT, callbackOrigin, signInInBrowser } from './signIn.js'
export { downloadUpdate, installUpdate } from './updates.js'
export {
  hasServiceWorker,
  lookForBuild,
  registerServiceWorker,
  reloadIntoBuild,
} from './serviceWorker.js'
export { openUrl, openLinkClicked } from './open.js'
export { librarySettings, revealInLibrary } from './library.js'
export { askToKeepData, storageAdvice } from './persistence.js'
export { settingsFileText } from './settingsFile.js'
export { beforeClosing } from './closing.js'
export { hasPython, runPython } from './python.js'
export {
  TERMINAL_ORIGIN,
  appShortcutFrom,
  closeTerminal,
  createTerminal,
  hasTerminal,
  isTerminalId,
  listTerminals,
  onTerminalEvent,
  terminalFrameUrl,
  terminalKey,
  terminalSeen,
} from './terminal.js'
export { canExportToFolder, chooseExportFolder, writeExportFolder } from './exportFolder.js'
export { canSavePdf, savePdf } from './printing.js'
export { hasMenuCommands, onMenuCommand, showInMenu } from './menu.js'
