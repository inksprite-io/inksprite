<template>
  <div
    ref="treeEl"
    class="w-full h-full flex flex-col relative"
    data-document-tree
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <!-- The projects behind a menu at the start, out of the way: switching is
         rare. The buttons at the end are this project's, at its top. -->
    <PanelHeader title="Outline">
      <template #start>
        <ProjectMenu :story-id="storyId" :project-items="projectMenuItems" />
      </template>
      <!-- The search across the project, which shows in the outline's place. -->
      <HeaderButton
        icon="pi pi-search"
        label="Search"
        data-action="search"
        @click="showSearch(storyId)"
      />
      <HeaderButton
        icon="pi pi-upload"
        label="Import"
        aria-haspopup="true"
        aria-controls="outline_import_menu"
        data-action="import"
        @click="importMenu?.toggle($event)"
      />
      <HeaderButton
        icon="pi pi-plus"
        label="New document"
        data-action="new-document"
        @click="rootNode?.createChild('text')"
      />
      <Menu id="outline_import_menu" ref="importMenu" :model="importMenuItems" :popup="true" />
    </PanelHeader>

    <ScrollPanel class="flex-1 min-h-0 overflow-auto overflow-x-hidden">
      <!-- Room under the last row, and as much again as the panel asks for
           (`--outline-spare`, see OutlinePanel). -->
      <div
        class="p-2 pb-[calc(10rem+var(--outline-spare,0px))]"
        role="tree"
        aria-label="Documents"
        aria-multiselectable="true"
        @click="clearOnSpace"
        @contextmenu="openRootMenu"
      >
        <DocumentNode
          v-if="root"
          ref="rootNode"
          :story-id="storyId"
          :document-id="root.id"
          :active-document-id="documentId"
          :chat-id="chatId"
          :is-dragging="isDragging"
          :extra-menu-items="projectMenuItems"
          :can-delete="false"
          @open="openDocument"
          @import="chooseCard"
          @import-folder="chooseFolder"
          @import-drive="openDriveDialog"
          @import-repository="openRepositoryDialog($event, null)"
          @refresh-repository="openRepositoryDialog(null, $event)"
          @chat-with="startCardChat"
          @reimport="reimportCard"
          @convert="convertDocument"
          @dragging="isDragging = $event"
        />
      </div>
    </ScrollPanel>

    <!-- What a drag of several selected rows shows under the pointer: how
         many go. Off screen, where the drag takes a picture of it. -->
    <div
      class="fixed top-0 -left-[1000px] min-w-5 h-5 px-1.5 rounded-full bg-primary-500 text-white text-xs leading-5 text-center font-semibold"
      aria-hidden="true"
      data-drag-count
    />

    <!-- Where files being dragged in from the desktop would land. -->
    <div
      v-if="dropTarget"
      class="pointer-events-none absolute inset-2 rounded border-2 border-dashed border-primary-500 bg-primary-500/10 flex items-start justify-center pt-2"
      data-drop-hint
    >
      <span
        class="max-w-[90%] truncate px-3 py-1 rounded bg-surface-0 dark:bg-surface-900 text-sm text-surface-700 dark:text-surface-200 shadow"
      >
        Drop to import into {{ dropTarget.title }}
      </span>
    </div>

    <!-- Anything: a card, a lorebook, a markdown file, or a file to keep as
         it is — a PDF, an image. What it is gets decided by looking at it.
         Several at once go in as a batch; a folder goes in with its folders. -->
    <input ref="cardInput" type="file" class="hidden" multiple @change="readChosenCard" />
    <input
      ref="folderInput"
      type="file"
      class="hidden"
      webkitdirectory
      @change="readChosenFolder"
    />

    <RepositoryDialog
      ref="repositoryDialog"
      v-model:visible="showRepositoryDialog"
      :story-id="storyId"
      :parent-id="repositoryParentId"
      :refresh-id="repositoryRefreshId"
    />
    <DriveImportDialog v-if="driveOffered" ref="driveDialog" :story-id="storyId" />
    <CardImportDialog v-model:visible="showCardDialog" :found="found" @confirm="importCard" />
    <CardChatDialog
      v-model:visible="showCardChatDialog"
      :card="pendingCard"
      :last-user-name="lastUserName"
      @confirm="openCardChat"
    />
    <ConvertDialog :story-id="storyId" :document-id="converting" @close="converting = null" />
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Menu from 'primevue/menu'
import ScrollPanel from 'primevue/scrollpanel'
import { useToast } from 'primevue/usetoast'
import { useConfirm } from 'primevue/useconfirm'
import DocumentNode from './DocumentNode.vue'
import CardImportDialog from './CardImportDialog.vue'
import CardChatDialog from './CardChatDialog.vue'
import ConvertDialog from './ConvertDialog.vue'
import RepositoryDialog from './RepositoryDialog.vue'
import DriveImportDialog from './DriveImportDialog.vue'
import { importItems } from './importItems.js'
import HeaderButton from '../layout/HeaderButton.vue'
import PanelHeader from '../layout/PanelHeader.vue'
import ProjectMenu from '../projects/ProjectMenu.vue'
import { useProjectActions } from '@/composables/useProjectActions.js'
import { showSearch } from '@/composables/useProjectSearch.js'
import { useCardChat } from '@/composables/useCardChat'
import { useBulkImport, describeImport } from '@/composables/useBulkImport'
import { useCardImport, NotACardError } from '@/composables/useCardImport'
import { useDocuments } from '@/composables/useDocuments'
import { undoKeyOf, useTreeHistory } from '@/composables/useTreeHistory.js'
import { useTreeSelection } from '@/composables/useTreeSelection.js'
import {
  carriesFiles,
  folderOf,
  gatherFiles,
  listDropped,
  listFiles,
  withoutJunk,
} from '@/files/batch.js'
import { entriesOfFolder } from '@/source/gather.js'
import { looksLikeCodebase } from '@/source/detect.js'
import { repositoryOf } from '@/source/tree.js'
import { driveAvailable } from '@/drive/config.js'
import { mayHoldProject, packageOfFolder, packageOfZip } from '@/scrivener/package.js'
import { openProject, writeProject } from '@/scrivener/project.js'
import { useApplicationState } from '@/composables/useApplicationState'
import { useCardLibraryPanel } from '@/composables/useCardLibraryPanel.js'
import { ancestorsOf } from '@/utils/ancestors.js'

const props = defineProps({
  storyId: { type: String, required: true },
  documentId: { type: String, default: null },
  /** The chat a document is hidden from or shown in, when one is open. */
  chatId: { type: String, default: null },
})

const emit = defineEmits(['open', 'select-chat'])

const toast = useToast()
const confirm = useConfirm()
const api = useDocuments(props.storyId)

/** @type {import('vue').Ref<any>} */
const rootNode = ref(null)

/**
 * The space under the last document is the project. Right-clicking it offers
 * the project's own menu — the node's, not a copy of it, so the two can never
 * drift apart.
 *
 * Only the space: a right-click that landed on a document has already been
 * answered by that document's menu, and this would put a second one over it.
 *
 * @param {MouseEvent} event
 */
const openRootMenu = event => {
  if (/** @type {HTMLElement} */ (event.target).closest('[role="treeitem"]')) return
  event.preventDefault()
  rootNode.value?.showContextMenu(event)
}

const isDragging = ref(false)

// The rows selected go back to being the document open once another is
// opened, from here or from anywhere else, and on a click under the rows.
const selection = useTreeSelection(props.storyId)
watch(() => props.documentId, selection.opened)

/** @param {MouseEvent} event */
const clearOnSpace = event => {
  if (!(/** @type {HTMLElement} */ (event.target).closest('[role="treeitem"]'))) selection.clear()
}

const projectActions = useProjectActions()

const cards = useCardImport(props.storyId)
const { roleplay } = useApplicationState()
const { open: openCardLibrary } = useCardLibraryPanel()
const bulk = useBulkImport(props.storyId)
const cardChats = useCardChat(props.storyId)
/** @type {import('vue').Ref<any>} */
const cardInput = ref(null)
/** @type {import('vue').Ref<any>} */
const folderInput = ref(null)

const showRepositoryDialog = ref(false)
/** Where a new repository goes. @type {import('vue').Ref<string|null>} */
const repositoryParentId = ref(null)
/** The repository being refreshed, when that is what the dialog is for. @type {import('vue').Ref<string|null>} */
const repositoryRefreshId = ref(null)
/** @type {import('vue').Ref<any>} */
const repositoryDialog = ref(null)

/**
 * @param {string|null} parentId - The folder to import a repository into
 * @param {string|null} refreshId - Or the repository to refresh
 */
const openRepositoryDialog = (parentId, refreshId) => {
  repositoryParentId.value = parentId
  repositoryRefreshId.value = refreshId
  showRepositoryDialog.value = true
}
/** Whether this build can import from Drive here; the dialog is not made otherwise. */
const driveOffered = driveAvailable()
/** @type {import('vue').Ref<any>} */
const driveDialog = ref(null)

/**
 * Called within the menu's click, which is what lets the dialog open
 * Google's sign-in straight away.
 *
 * @param {string} folderId
 */
const openDriveDialog = folderId => driveDialog.value?.open(folderId)
const showCardDialog = ref(false)
/** @type {import('vue').Ref<import('@/composables/useCardImport.js').Found|null>} */
const found = ref(null)
/** The folder the card was asked for on, which is where it lands. */
const importInto = ref(null)

const showCardChatDialog = ref(false)
/** @type {import('vue').Ref<import('@/cards/chat.js').CardChat|null>} */
const pendingCard = ref(null)
const lastUserName = ref('')

/**
 * Start a chat on a card, once the writer has said who they are in it, and
 * which greeting opens it when there is more than one.
 *
 * @param {string} folderId
 */
const startCardChat = async folderId => {
  const card = await cardChats.read(folderId)
  if (!card) return
  lastUserName.value = cardChats.lastUserName()
  pendingCard.value = card
  showCardChatDialog.value = true
}

/**
 * @param {{userName: string, greeting: number}} answers
 */
const openCardChat = async ({ userName, greeting }) => {
  const card = pendingCard.value
  showCardChatDialog.value = false
  if (!card) return

  try {
    const chat = await cardChats.start(card, { userName, greeting })
    emit('select-chat', chat.id)
  } catch (error) {
    toast.add({
      severity: 'error',
      detail: `The chat couldn't start. ${error.message}`,
      life: 6000,
    })
  } finally {
    pendingCard.value = null
  }
}

/**
 * @param {string} documentId - The folder to import into
 */
const chooseCard = documentId => {
  importInto.value = documentId
  // Cleared so that choosing the same file twice still fires a change.
  if (cardInput.value) cardInput.value.value = ''
  cardInput.value?.click()
}

/**
 * @param {string} documentId - The folder to import a folder into
 */
const chooseFolder = documentId => {
  importInto.value = documentId
  if (folderInput.value) folderInput.value.value = ''
  folderInput.value?.click()
}

/**
 * Read what was chosen and say what is in it. Nothing is written until the
 * dialog is answered. Several files chosen together are a batch, which asks
 * nothing.
 *
 * @param {Event} event
 */
const readChosenCard = async event => {
  const files = /** @type {HTMLInputElement} */ (event.target).files
  if (!files || files.length === 0) return
  if (files.length > 1) return importBatch(gatherFiles(files), importInto.value)
  const file = files[0]
  const scrivener = await scrivenerIn([{ file, folders: [] }])
  if (scrivener) return importScrivener(scrivener, importInto.value)
  await readOne(file)
}

/**
 * One file chosen alone: looked at, and asked about when there is something
 * to ask.
 *
 * @param {File} file
 */
const readOne = async file => {
  try {
    // With Roleplay off a card is read as a file, and imports as one.
    const it = await cards.inspect(file)
    // A card has questions only askable now; a document has none, and a dialog
    // that asks nothing is a click for its own sake.
    if (it.asks) {
      found.value = it
      showCardDialog.value = true
      return
    }
    found.value = it
    await importCard({})
  } catch (error) {
    // A file with no card in it is the ordinary mistake — the wrong PNG — and
    // it is worth saying which rather than failing silently.
    toast.add({
      severity: error instanceof NotACardError ? 'warn' : 'error',
      detail: `Nothing was imported. ${error.message}`,
      life: 6000,
    })
  }
}

/**
 * A folder chosen whole: every file under it, in the folders it came in.
 * @param {Event} event
 */
const readChosenFolder = async event => {
  const files = /** @type {HTMLInputElement} */ (event.target).files
  if (!files || files.length === 0) return
  await importListed(listFiles(files), importInto.value)
}

/**
 * Import what was chosen or dropped. A Scrivener project comes in as one. A
 * folder that looks like a codebase is asked about first, since it can come
 * in as a repository instead. Closing the question imports nothing.
 *
 * @param {import('@/files/batch.js').Gathered[]} listed
 * @param {string|null} parentId - Where it goes; the project's top when null
 */
const importListed = async (listed, parentId) => {
  const scrivener = await scrivenerIn(listed)
  if (scrivener) return importScrivener(scrivener, parentId)

  const folder = folderOf(listed)
  const paths = entriesOfFolder(listed).entries.map(entry => entry.path)
  if (!folder || !looksLikeCodebase(paths)) return importBatch(withoutJunk(listed), parentId)

  confirm.require({
    header: 'Import as a repository?',
    message: `${folder} looks like a codebase.`,
    icon: 'pi pi-code',
    rejectProps: { label: 'Import as files', severity: 'secondary', outlined: true },
    acceptProps: { label: 'Import as repository' },
    accept: () => importRepository(listed, parentId),
    reject: () => importBatch(withoutJunk(listed), parentId),
  })
}

/**
 * The Scrivener project in what was chosen or dropped, when there is one: a
 * `.scriv` folder, or a file on its own that holds one, such as a `.scriv`
 * the browser zipped when it was chosen.
 *
 * @param {import('@/files/batch.js').Gathered[]} listed
 * @returns {Promise<import('@/scrivener/package.js').ScrivenerPackage|null>}
 */
const scrivenerIn = async listed => {
  const folder = packageOfFolder(listed)
  if (folder) return folder
  const [only] = listed
  return listed.length === 1 && mayHoldProject(only.file) ? packageOfZip(only.file) : null
}

/**
 * Write a Scrivener project into a folder named after it, saying what didn't
 * come in. One that cannot be read writes nothing, and says why.
 *
 * @param {import('@/scrivener/package.js').ScrivenerPackage} pack
 * @param {string|null} parentId - Where it goes; the project's top when null
 */
const importScrivener = async (pack, parentId) => {
  let project
  try {
    project = await openProject(pack)
  } catch (error) {
    toast.add({ severity: 'error', detail: `Nothing was imported. ${error.message}`, life: 6000 })
    return
  }
  const result = await writeProject(props.storyId, project, {
    parentId: parentId || undefined,
    asFolder: true,
  })
  tellImport(result)
}

/**
 * Hand a folder to the repository dialog, which imports it saying how it
 * goes, with a Stop.
 *
 * @param {import('@/files/batch.js').Gathered[]} listed
 * @param {string|null} parentId
 */
const importRepository = async (listed, parentId) => {
  openRepositoryDialog(parentId, null)
  await nextTick()
  await repositoryDialog.value?.importListed(listed)
}

/**
 * Write a batch. The tree fills in as the files land, which is the progress
 * bar; what didn't come in is said at the end.
 *
 * @param {import('@/files/batch.js').Gathered[]} gathered
 * @param {string|null} parentId - Where it goes; the project's top when null
 */
const importBatch = async (gathered, parentId) => {
  if (gathered.length === 0) return
  tellImport(await bulk.importMany(gathered, { parentId: parentId || undefined }))
}

/**
 * Say what a batch left out, or brought in that the outline doesn't show.
 * One that all came in says nothing.
 *
 * @param {import('@/composables/useBulkImport.js').Imported} result
 */
const tellImport = result => {
  const said = describeImport(result)
  if (said) toast.add({ ...said, life: said.severity === 'info' ? 5000 : 10000 })
}

/**
 * The folder a drag from the desktop is over: the folder or card under the
 * pointer, a document's folder, or the project when it is over the space below.
 *
 * @type {import('vue').Ref<{id: string, title: string}|null>}
 */
const dropTarget = ref(null)
/** Enters and leaves nest as the drag crosses the rows; the zone is left at zero. */
let dragDepth = 0

/** @param {DragEvent} event */
const targetOf = event => {
  const row = /** @type {HTMLElement} */ (event.target).closest?.('[role="treeitem"]')
  const id = row?.getAttribute('data-document-id') || root.value?.id
  let document = id ? api.get(id) : null
  // A drop on a document lands in its folder, past any document holding it
  // but a card, which takes it as a folder does.
  if (document && !api.takesDocuments(document)) {
    document = [...ancestorsOf(api.get, document)].find(at => api.takesDocuments(at)) ?? null
  }
  // Nothing is imported into a repository; a drop on one lands beside it.
  const repository = repositoryOf(api.get, document)
  if (repository) document = api.get(repository.parentId) || root.value
  return document ? { id: document.id, title: api.displayTitle(document) } : null
}

/** @param {DragEvent} event */
const onDragEnter = event => {
  if (!carriesFiles(event.dataTransfer)) return
  event.preventDefault()
  dragDepth++
  dropTarget.value = targetOf(event)
}

/** @param {DragEvent} event */
const onDragOver = event => {
  if (!carriesFiles(event.dataTransfer)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  const target = targetOf(event)
  if (target?.id !== dropTarget.value?.id) dropTarget.value = target
}

/** @param {DragEvent} event */
const onDragLeave = event => {
  if (!carriesFiles(event.dataTransfer)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dropTarget.value = null
}

/**
 * Files dropped from the desktop go into the folder they were dropped on.
 * A drag of a document within the tree is not this, and is left to the
 * rows.
 *
 * @param {DragEvent} event
 */
const onDrop = async event => {
  if (!carriesFiles(event.dataTransfer)) return
  event.preventDefault()
  dragDepth = 0
  const target = targetOf(event)
  dropTarget.value = null
  if (!event.dataTransfer || !target) return
  await importListed(await listDropped(event.dataTransfer), target.id)
}

/**
 * The document being asked about converting to Markdown, while it is.
 * @type {import('vue').Ref<string|null>}
 */
const converting = ref(null)

/**
 * Turn a document's text into Markdown with a model, as a long job. Asked
 * first, with the size of it and the model: a book is many requests. The
 * Markdown is a new document under it; the document itself is left as it is.
 *
 * @param {string} documentId
 */
const convertDocument = documentId => {
  if (api.get(documentId)) converting.value = documentId
}

/**
 * Read a card back out of its folder and ask the import's questions again,
 * for writing it there afresh: the card has stayed as it arrived in the
 * sidecar, and only the answers, and the edits since, are given up.
 *
 * @param {string} folderId - The card folder
 */
const reimportCard = async folderId => {
  try {
    found.value = await cards.inspectCard(folderId)
    importInto.value = null
    showCardDialog.value = true
  } catch (error) {
    toast.add({
      severity: error instanceof NotACardError ? 'warn' : 'error',
      detail: `Nothing was imported. ${error.message}`,
      life: 6000,
    })
  }
}

/**
 * @param {{useSystemPrompt: boolean}} answers
 */
const importCard = async answers => {
  const card = found.value
  showCardDialog.value = false
  if (!card) return

  try {
    const written = await cards.write(card, { parentId: importInto.value, ...answers })
    // The outline shows what came in. A scan it doesn't show: a model can't
    // read one.
    if (written.scan) {
      toast.add({
        severity: 'info',
        detail: `${written.title} is a PDF with no extractable text.`,
        life: 5000,
      })
    }
  } catch (error) {
    toast.add({
      severity: 'error',
      detail: `Nothing was imported. ${error.message}`,
      life: 6000,
    })
  } finally {
    found.value = null
  }
}

/**
 * The project root is a node like any other. Rendering it here rather than as a
 * separate header means its children sit inside the node's own drag list —
 * without that, the top level of the tree is where new documents land and the
 * one place nothing can be dragged out of.
 */
const root = computed(() => api.root.value)

/** @type {import('vue').Ref<any>} */
const importMenu = ref(null)

/** The Import at the top of the outline: what the project's own Import offers. */
const importMenuItems = computed(() => {
  const id = root.value?.id
  if (!id) return []
  return importItems({
    files: () => chooseCard(id),
    folder: () => chooseFolder(id),
    card: roleplay.value ? () => openCardLibrary({ into: id }) : null,
    drive: () => openDriveDialog(id),
    repository: () => openRepositoryDialog(id, null),
  })
})

/**
 * Opening is the layout's to handle: it makes the document the one the story
 * remembers, and shows the editor if it was hidden.
 *
 * @param {string} documentId
 */
const openDocument = documentId => emit('open', documentId)

/** What can be done to the project: on the root's menu, and under Projects in the header. */
const projectMenuItems = computed(() => projectActions.itemsFor(props.storyId, { current: true }))

const history = useTreeHistory(props.storyId)
/** @type {import('vue').Ref<HTMLElement|null>} */
const treeEl = ref(null)

/**
 * Show the writer the document a step was taken on, and give its row the
 * keys, when it is on screen.
 * @param {string} documentId
 * @returns {Promise<boolean>} Whether its row was on screen to take them
 */
const focusRow = documentId =>
  nextTick(() => {
    const row = /** @type {HTMLElement|null|undefined} */ (
      treeEl.value?.querySelector(`[role="treeitem"][data-document-id="${documentId}"]`)
    )
    row?.focus()
    return Boolean(row)
  })

/**
 * Take a step back, or do it again. One whose document has changed since
 * does nothing.
 * @param {'undo'|'redo'} way
 */
const take = way => {
  const taken = history[way]()
  if (!taken?.done) return
  // The selection goes with the focus, where the row is on screen to take
  // it: one brought back inside a shut folder leaves it as it was.
  focusRow(taken.documentId).then(found => {
    if (found) selection.moveTo(taken.documentId)
  })
}

/**
 * Undo the last thing done in the outline. A document made goes to the
 * trash, with whatever has been written in it since, and a redo brings it
 * back.
 * @returns {boolean} Whether there was anything to undo
 */
const undo = () => {
  if (!history.nextUndo()) return false
  take('undo')
  return true
}

/** @returns {boolean} Whether there was anything to redo */
const redo = () => {
  if (!history.nextRedo()) return false
  take('redo')
  return true
}

/**
 * Command-Z and Shift-Command-Z, while the writer is in the outline, or on
 * nothing else: a delete takes away the row that had the focus, and a click
 * on the space under the rows focuses the split the outline is in. A field
 * keeps the keys for its own text, the editor and the rename among them.
 * @param {KeyboardEvent} event
 */
const onKeyDown = event => {
  const key = undoKeyOf(event)
  const tree = treeEl.value
  if (!key || event.defaultPrevented || !tree || tree.getClientRects().length === 0) return
  const focused = /** @type {HTMLElement|null} */ (document.activeElement)
  const here = !focused || focused.contains(tree) || tree.contains(focused)
  if (!here || focused?.closest?.('input, textarea, select, [contenteditable="true"]')) return
  if (key === 'undo' ? undo() : redo()) event.preventDefault()
}

onMounted(() => {
  api.init()
  document.addEventListener('keydown', onKeyDown)
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKeyDown))
</script>
