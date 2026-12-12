<template>
  <div class="h-full flex bg-surface-50 dark:bg-surface-950">
    <!-- Mobile Layout (small screens) -->
    <div v-if="isMobile" class="flex flex-col h-full w-full">
      <MobileTopBar
        v-if="!focused"
        :active-mobile-tab="mobileTab"
        :has-story="Boolean(currentStoryId)"
        @update:active-mobile-tab="activeMobileTab = $event"
      />
      <div class="flex-1 overflow-hidden">
        <!-- The tree, the editor and the chats all load by story id, and a
             cold load has to find the URL's project and load it first.
             Nothing of theirs renders until it has. -->
        <!-- Keyed on the project: every view in it binds to one project's
             tree, tabs and chats when it mounts. -->
        <MobileView
          v-if="currentStoryId"
          :key="`mobile-view:${currentStoryId}`"
          :active-mobile-tab="mobileTab"
          :story-id="currentStoryId"
          :document-id="currentDocumentId"
          :chat-id="activeChatId"
          @update:active-mobile-tab="activeMobileTab = $event"
        />
      </div>
    </div>

    <!-- Desktop Layout (medium+ screens) -->
    <div v-else class="flex flex-row h-full w-full">
      <!-- Navbar -->
      <div v-if="!focused" class="flex shrink-0">
        <AppNavbar
          :layout="layout"
          :has-story="Boolean(currentStoryId)"
          @select-tab="selectTab"
          @open-settings="openSettings()"
        />
      </div>

      <div class="flex-1 overflow-hidden">
        <DesktopView
          v-if="currentStoryId"
          :layout="layout"
          :story-id="currentStoryId"
          :document-id="currentDocumentId"
          :chat-id="activeChatId"
          @select-chat="openChat"
          @open-document="openDocument"
          @toggle="togglePanel"
        />
      </div>

      <SettingsDialog v-model:visible="settingsVisible" :story-id="currentStoryId" />
    </div>

    <!-- Every project in a table, from the outline's menu or
         Shift-Command-O. -->
    <ProjectsDialog v-model:visible="projectsVisible" :story-id="currentStoryId" />

    <!-- The project's documents in a table, from Command-O. -->
    <OpenDocumentDialog
      v-if="currentStoryId"
      :key="`open-document:${currentStoryId}`"
      v-model:visible="openDocumentVisible"
      :story-id="currentStoryId"
    />

    <!-- App-wide, over whichever layout is showing; a card picked in it goes
         into the project open. -->
    <CardLibraryDialog :story-id="currentStoryId" />

    <!-- A text document's versions, from the outline or its tab. -->
    <VersionsDialog v-if="currentStoryId" :key="currentStoryId" :story-id="currentStoryId" />

    <!-- A picture in a document at its own size, from the editor or a chat. -->
    <PictureViewer />

    <Welcome
      :visible="appState.showWelcomeDialog.value"
      @update:visible="appState.setShowWelcomeDialog($event)"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch, watchEffect, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useApplicationState } from '@/composables/useApplicationState'
import { useDocuments } from '@/composables/useDocuments'
import { useScreenSize } from '@/composables/useScreenSize'
import { useStoriesStore } from '@/stores/storiesStore'
import { useProjectViewsStore } from '@/stores/projectViewsStore.js'
import { pushProjectToRoute, replaceProjectInRoute, storyIdFromRoute } from '@/utils/routeHelpers'
import { useAIProvidersStore } from '@/stores/aiProvidersStore'
import { signInOf } from '@/ai/providers.js'
import { useAIConfig } from '@/composables/useAIConfig'
import { seedRecentModels, stampEveryChat } from '@/composables/useChatPresets'
import { giveToolChoices, moveToolSwitches } from '@/composables/useToolChoices.js'
import { useProjects } from '@/composables/useProjects'
import { useLastOpened } from '@/composables/useLastOpened.js'
import { saveNow } from '@/composables/useSaveBeforeClosing.js'
import {
  askForProject,
  bringWindowForward,
  letGoOfProject,
  onProjectAsked,
  projectsElsewhere,
  takeProject,
} from '@/platform/windows.js'

import Welcome from '@/components/common/Welcome.vue'
import AppNavbar from './layout/AppNavbar.vue'
import MobileTopBar from './layout/MobileTopBar.vue'
import MobileView from './layout/MobileView.vue'
import DesktopView from './layout/DesktopView.vue'
import SettingsDialog from './settings/SettingsDialog.vue'
import CardLibraryDialog from './cards/CardLibraryDialog.vue'
import ProjectsDialog from './projects/ProjectsDialog.vue'
import OpenDocumentDialog from './search/OpenDocumentDialog.vue'
import VersionsDialog from './editor/VersionsDialog.vue'
import PictureViewer from './editor/PictureViewer.vue'
import { useSettingsPanel } from '@/composables/useSettingsPanel.js'
import { useProjectsDialog } from '@/composables/useProjectsDialog.js'
import { useOpenDocumentDialog } from '@/composables/useOpenDocumentDialog.js'
import { useMenuCommands } from '@/composables/useMenuCommands.js'
import { useSidebarTab } from '@/composables/useSidebarTab.js'
import { useEditorRequest } from '@/composables/useEditorRequest.js'
import { useChatRequest } from '@/composables/useChatRequest.js'
import { useChatTabs } from '@/composables/useChatTabs.js'
import { useFocusMode, useFocusModeKeys } from '@/composables/useFocusMode.js'
import { useProjectSearchKey } from '@/composables/useProjectSearch.js'
import { usePrintKey } from '@/composables/usePrint.js'
import {
  NO_PROJECT_LAYOUT,
  PANELS,
  normalizeLayout,
  selectSidebarTab,
  keptWithoutAI,
  togglePanel as toggled,
  withChatShown,
  withoutAI,
} from './layout/layout.js'

const route = useRoute()
const router = useRouter()
const { isMobile, isNarrow } = useScreenSize()
const storiesStore = useStoriesStore()
const projectViewsStore = useProjectViewsStore()
const appState = useApplicationState()
const projects = useProjects()

/** The project the URL names. */
const routeStoryId = computed(() => storyIdFromRoute(route.params.storyId))

/**
 * The project open. Set once the URL's project is known to exist and its tree
 * is loaded, so nothing below renders against a project that is not there.
 */
const currentStoryId = ref('')

/**
 * The document the writer is in: the project's last document, while that is
 * a text document still in the tree. The story remembers it, not the URL.
 */
const currentDocumentId = computed(() =>
  currentStoryId.value ? useDocuments(currentStoryId.value).activeDocumentId.value : ''
)

// The project the app opens on next time is the one the writer was in last.
useLastOpened(() => currentStoryId.value)
// Focus mode is the document alone, so there is nothing to be in it with no
// project open. See useFocusMode.
useFocusModeKeys()
// Mod-Shift-F searches the project open, from anywhere in it.
useProjectSearchKey(() => currentStoryId.value)
// Mod-P prints the document open, rather than the app.
usePrintKey(() => currentStoryId.value)
const focusMode = useFocusMode()
const focused = computed(() => focusMode.focused.value && Boolean(currentStoryId.value))

const activeMobileTab = ref('write')

/** The phone's views that are the AI's, which go when it is switched off. */
const AI_MOBILE_TABS = ['chat', 'narration']

/**
 * The phone shows one thing at a time, and with no project open only the
 * settings and the writing view, which says so, are things. With the AI
 * switched off its views are not things either, and in focus mode only the
 * writing view is.
 */
const mobileTab = computed(() => {
  const tab = activeMobileTab.value
  if (focused.value) return 'write'
  if (!appState.aiEnabled.value && AI_MOBILE_TABS.includes(tab)) return 'write'
  return currentStoryId.value || tab === 'settings' ? tab : 'write'
})

/** The project's layout as it keeps it, which the AI switched off leaves alone. */
const storedLayout = computed(() =>
  normalizeLayout(projectViewsStore.getView(currentStoryId.value)?.layout)
)

/**
 * Which panels are showing. Read off the project's view, so each project
 * reopens the way it was left; see layout.js for the rules.
 */
const layout = computed(() => {
  if (!currentStoryId.value) return NO_PROJECT_LAYOUT
  return appState.aiEnabled.value ? storedLayout.value : withoutAI(storedLayout.value)
})

/**
 * Keep a change to the layout in the project's view. With the AI switched
 * off, the chat and the editor are kept as they were rather than as they
 * show, so switching it back on brings the chat back.
 * @param {import('@/types/models.js').StoryLayout} next
 */
const setLayout = next => {
  if (!currentStoryId.value) return
  const kept = appState.aiEnabled.value ? next : keptWithoutAI(next, storedLayout.value)
  projectViewsStore.updateView(currentStoryId.value, { layout: kept })
}

/** @param {import('./layout/layout.js').Panel} panel */
const togglePanel = panel => setLayout(toggled(layout.value, panel))

/**
 * Show a panel that is hidden, because the writer just picked something that
 * belongs in it. Nothing else about the layout moves.
 * @param {import('./layout/layout.js').Panel} panel
 */
const showPanel = panel => {
  if (!layout.value[panel]) setLayout({ ...layout.value, [panel]: true })
}

/**
 * Open a document in the editor, and the editor with it: picking a document
 * from the outline while the editor is hidden means wanting to see it. It
 * opens as a preview, which the next pick replaces until it is kept.
 * @param {string} documentId
 */
const openDocument = documentId => {
  useDocuments(currentStoryId.value).open(documentId, { preview: true })
  showPanel(PANELS.EDITOR)
}

/**
 * Pick a list on the rail.
 * @param {import('./layout/layout.js').SidebarTab} tab
 */
const selectTab = tab => setLayout(selectSidebarTab(layout.value, tab))

// A list asked for from deeper in the writer is shown, never toggled away as
// a second click on the rail would: on a phone its tab, here the sidebar.
// One asked for only where the sidebar is showing leaves the rest alone.
const sidebarTab = useSidebarTab()
watch(sidebarTab.requested, () => {
  const request = sidebarTab.take()
  if (!request) return
  const { tab, open } = request
  if (!open && (isMobile.value || !layout.value.sidebar)) return
  if (isMobile.value) activeMobileTab.value = tab
  else setLayout({ ...layout.value, sidebar: true, sidebarTab: tab })
})

/** Show the editor, where it is hidden: on a phone its tab, here its panel. */
const showEditor = () => {
  if (isMobile.value) activeMobileTab.value = 'write'
  else showPanel(PANELS.EDITOR)
}

// The editor asked for from deeper in the writer, having had a tab opened in
// it.
const editorRequest = useEditorRequest()
watch(editorRequest.requested, () => {
  if (editorRequest.take()) showEditor()
})

// Shared with anything that opens the settings from inside the writer. On a
// phone the settings are a tab, so a request to see them goes there instead.
const { visible: settingsVisible, open: openSettings } = useSettingsPanel()
watch(settingsVisible, visible => {
  if (visible && isMobile.value) {
    activeMobileTab.value = 'settings'
    settingsVisible.value = false
  }
})

/**
 * The open project's chat tabs, which the chat panel shows, and whose showing
 * chat the outline shows and hides documents for. Each project keeps its own, so the
 * chat showing does not follow the writer to another project.
 */
const chatTabs = computed(() => (currentStoryId.value ? useChatTabs(currentStoryId.value) : null))
const activeChatId = computed(() => chatTabs.value?.activeChatId.value ?? null)

/**
 * Show a chat, in a tab of its own beside the one showing, and the panel it
 * is in. One picked from the list is already open there, and is only
 * brought forward.
 * @param {string} chatId
 */
const openChat = chatId => {
  chatTabs.value?.open(chatId)
  showPanel(PANELS.CHAT)
}

/**
 * Show the chat, where it is hidden: on a phone its tab, here its panel, and
 * in a narrow window, where it folds away while the sidebar is open, by
 * closing the sidebar (`withChatShown`).
 */
const showChat = () => {
  if (isMobile.value) {
    activeMobileTab.value = 'chat'
    return
  }
  const next = withChatShown(layout.value, isNarrow.value)
  if (next !== layout.value) setLayout(next)
}

// In the desktop app, the File and Window menus' keys: a new document or
// chat, the tab the writer is in closed, reopened or stepped from, a document
// to open, the projects and the settings. In a browser, the keys that open.
const { visible: projectsVisible } = useProjectsDialog()
const { visible: openDocumentVisible } = useOpenDocumentDialog()
useMenuCommands({ storyId: () => currentStoryId.value, showEditor, showChat })

// Needed to handle OAuth messages
const aiProvidersStore = useAIProvidersStore()
const aiConfig = useAIConfig()

/**
 * Follow the URL to its project. A URL that names nothing — an old one, a
 * project since deleted — goes to the root, which opens the most recent
 * project instead. A project open in another window is shown there, and
 * this one goes back to its own, or with none to the most recent.
 */
const openRouteProject = async () => {
  const storyId = routeStoryId.value
  if (!storyId) return openMostRecentProject()

  await storiesStore.ensureInitialized()
  await projects.refresh()
  if (!storiesStore.getStory(storyId)) {
    currentStoryId.value = ''
    router.replace('/')
    return
  }

  const { held, stale, first } = await takeProject(storyId, 'open')
  if (!held) {
    askForProject(storyId)
    if (currentStoryId.value) replaceProjectInRoute(router, currentStoryId.value)
    else router.replace('/')
    return
  }
  // The writer went on to another project while this one was being taken.
  if (routeStoryId.value !== storyId) {
    if (currentStoryId.value !== storyId) letGoOfProject(storyId, 'open')
    return
  }
  // Another window has had the project since this one last did, and what
  // this one kept of it is behind: the page reads it all again.
  if (stale) {
    await saveNow()
    window.location.reload()
    return
  }
  if (first) await storiesStore.readAfresh(storyId)

  const api = useDocuments(storyId)
  await api.init()
  // The project not saved yet, left untouched for this one, is let go of.
  if (storiesStore.fresh && storiesStore.fresh.id !== storyId) storiesStore.dropFresh()
  currentStoryId.value = storyId

  // A project opened for the first time opens on its first document; one
  // with none shows the invitation. A project closed down to no tabs stays
  // that way: that was a choice.
  if (!api.tabs.value.active && !projectViewsStore.getView(storyId)?.openDocumentIds) {
    const first = api.firstTextDocument()
    if (first) api.open(first.id)
  }
}

/**
 * Nothing in the URL names a project: the app was opened at its root, or the
 * project that was open is gone. Go to the project the writer was last in on
 * this copy of the app, or with none opened here the one changed last, and
 * with no projects, to one not saved yet, Untitled project, which is saved
 * once something is done in it. In the desktop app, projects open in other
 * windows are passed over: a new window with every project open elsewhere
 * starts in a new one, as with none.
 */
const openMostRecentProject = async () => {
  currentStoryId.value = ''
  await Promise.all([storiesStore.ensureInitialized(), projectViewsStore.ensureInitialized()])
  await projects.refresh()
  const away = await projectsElsewhere()
  const ids = storiesStore
    .getAllStoriesOrdered()
    .map(story => story.id)
    .filter(id => !away.has(id))
  const storyId =
    projectViewsStore.lastOpened(ids) ?? ids[0] ?? (await storiesStore.createFresh()).id
  replaceProjectInRoute(router, storyId)
}

watch(routeStoryId, openRouteProject, { immediate: true })

// A project that comes while the one open is not saved yet, synced from
// another device or accepted from a friend, is opened as one there at the
// start would have been, and the untouched one let go of.
watch(
  () => storiesStore.stories.size,
  count => {
    if (storiesStore.isFresh(currentStoryId.value) && count > 0) openMostRecentProject()
  }
)

// The project open, gone to the trash or deleted, here or on another device,
// closes, and the most recent other one opens in its place.
watch(
  () => Boolean(currentStoryId.value) && !storiesStore.getStory(currentStoryId.value),
  gone => {
    if (gone) router.replace('/')
  }
)

/**
 * Let go of a project left, for another window to take, once what was done
 * in it is saved. One come back to meanwhile is kept.
 * @param {string} storyId
 */
const leave = async storyId => {
  try {
    await saveNow()
  } finally {
    if (currentStoryId.value !== storyId) letGoOfProject(storyId, 'open')
  }
}

// The project left keeps its tabs but not their editor states, and is let go
// of. Its chat tabs are its own, and the one switched to brings back its own.
watch(currentStoryId, (storyId, previous) => {
  if (previous) {
    useDocuments(previous).releaseTabs()
    leave(previous)
  }
})

// The window is titled with its project, so that the windows can be told
// apart: in the Window menu and the Dock, and as a browser's tabs. An
// Untitled project not saved yet leaves it inksprite, which is what a first
// visit sees, a search engine's among them.
watchEffect(() => {
  const storyId = currentStoryId.value
  document.title =
    storyId && !storiesStore.isFresh(storyId)
      ? `${projects.nameOf(storyId)} — inksprite`
      : 'inksprite'
})

// Another window asking to see the project this one has: this one comes
// forward on it.
const stopAnswering = onProjectAsked(storyId => {
  if (storyId !== currentStoryId.value) pushProjectToRoute(router, storyId)
  bringWindowForward()
})

// A chat asked for from elsewhere, in the project it is in, shown once that
// project is the one open: on a phone its tab, here the chat panel.
const chatRequest = useChatRequest()
watch([chatRequest.requested, currentStoryId], () => {
  const chatId = currentStoryId.value && chatRequest.take(currentStoryId.value)
  if (!chatId) return
  if (isMobile.value) {
    chatTabs.value?.open(chatId)
    activeMobileTab.value = 'chat'
  } else openChat(chatId)
})

/**
 * Handle OAuth success message from callback window
 */
async function handleOAuthMessage(event) {
  // Verify origin for security
  if (event.origin !== window.location.origin) {
    return
  }

  if (event.data.type === 'oauth-success' && signInOf(event.data.provider)) {
    // Reload the provider from database to get the updated API key
    if (event.data.providerId) {
      await aiProvidersStore.reloadProvider(event.data.providerId)
    }

    // The form that started it checks the connection and says how it went.
    console.log(`Signed in to ${event.data.provider}`)
  }
}

// Initialize on mount
onMounted(async () => {
  await aiConfig.init()
  // Once: each chat from before chats kept their own model keeps the one it
  // runs on, whatever is picked on its profile from now on; then the model
  // menu learns the models used before it kept them.
  stampEveryChat().then(seedRecentModels)
  // Once: the web, Python and servers become switches of each profile's and
  // chat's own, from the lists that said before.
  giveToolChoices().then(moveToolSwitches)
  window.addEventListener('message', handleOAuthMessage)
  await appState.checkAndShowWelcomeDialog()
})

onUnmounted(() => {
  window.removeEventListener('message', handleOAuthMessage)
  stopAnswering()
})
</script>
