<template>
  <!-- Escape in the page puts the find away as well, as it does in the bar,
       and goes no further: focus mode, which Escape also leaves, stays. -->
  <div
    ref="root"
    class="h-full w-full flex flex-col items-center min-w-0"
    :data-editor="scope"
    :style="{ paddingBottom: barShown && covered ? `${covered}px` : undefined }"
    @keydown.esc="finding && ($event.stopPropagation(), closeFind())"
  >
    <!-- Find and replace, over the page rather than in it. See editor/search. -->
    <FindBar
      v-if="finding"
      ref="findBar"
      class="w-full"
      :query="query"
      :count="search?.matches.length ?? 0"
      :current="search?.current ?? -1"
      refinable
      :match-case="matchCase"
      :whole-word="wholeWord"
      replaceable
      :replacement="replacement"
      @update:query="lookFor"
      @update:match-case="refine({ matchCase: $event })"
      @update:whole-word="refine({ wholeWord: $event })"
      @update:replacement="replacement = $event"
      @next="step(1)"
      @previous="step(-1)"
      @replace="run(replaceCurrent(replacement))"
      @replace-all="run(replaceAll(replacement))"
      @close="closeFind"
    />
    <ScrollPanel
      ref="scrollPanel"
      class="flex-1 w-full min-h-0 min-w-0 overflow-auto overflow-x-hidden"
    >
      <div class="w-full h-full flex flex-col items-center min-w-0">
        <!-- Positioned, so that what is drawn over the text (the popovers,
             the drop cursor) is placed here and scrolls with it. -->
        <div
          ref="host"
          class="relative flex-1 w-full max-w-[50rem] min-w-0 px-4"
          @contextmenu="openMenu"
        >
          <!-- The view's own element, so that Vue, which adds and removes
               the popovers beside it, finds no node here it did not make. -->
          <div ref="page" />
          <LinkPopover
            v-if="linkPopover"
            v-bind="linkPopover"
            :suggest="query => documentLinks.suggest(query, props.documentId)"
            :complete="entry => documentLinks.completion(entry, props.documentId)"
            @open="documentLinks.open(linkPopover.href, props.documentId)"
            @copy="copyLink"
            @edit="editLink"
            @remove="unlink"
            @apply="applyLink"
            @close="closeLink"
            @menu="onLinkMenu"
          />
          <!-- What `[[` could be starting a link to, under it. -->
          <LinkSuggestions
            v-if="picker"
            :id="pickerId"
            class="absolute z-10"
            :style="{ left: `${picker.left}px`, top: `${picker.top}px` }"
            :entries="picker.entries"
            :active="picker.active"
            @pick="pickLink"
            @hover="picker.active = $event"
          />
          <PicturePopover
            v-if="picturePopover"
            :key="picturePopover.pos"
            :alt="picturePopover.alt"
            :left="picturePopover.left"
            :top="picturePopover.top"
            :editing="picturePopover.editing"
            @apply="applyAlt"
            @edit="picturePopover.editing = true"
            @view="viewPicture"
            @close="closePicture"
          />
          <!-- A new selection, a new bar: a menu open on the last one goes. -->
          <TextBar
            v-if="textBar && !isMobile"
            :key="`${textBar.from}-${textBar.to}`"
            :right="textBar.right"
            :top="textBar.top"
            :comment="textBar.from !== textBar.to"
            :suggestion="!!textBar.suggestion"
            :formatting="textBar.formatting"
            @comment="commentOn(textBar.from, textBar.to)"
            @accept="settleSuggestion(true)"
            @reject="settleSuggestion(false)"
            @link="editLink"
            @format="format"
          />
        </div>
      </div>
    </ScrollPanel>
    <!-- On a phone the buttons, the comment and the field are in a bar at the
         bottom, clear of the menu iOS keeps beside a selection, and lifted
         over the keyboard where iOS lets it cover the page. On the desktop a
         comment is read and written in the Comments tab, beside the text. -->
    <div
      v-if="barShown"
      class="w-full flex-none border-t border-surface-200 dark:border-surface-700 bg-surface-0 dark:bg-surface-850 px-2 py-1"
      data-comment-bar
    >
      <TextBar
        v-if="textBar"
        :key="`${textBar.from}-${textBar.to}`"
        docked
        :comment="textBar.from !== textBar.to"
        :suggestion="!!textBar.suggestion"
        :formatting="textBar.formatting"
        @comment="commentOn(textBar.from, textBar.to)"
        @accept="settleSuggestion(true)"
        @reject="settleSuggestion(false)"
        @link="editLink"
        @format="format"
      />
      <CommentBar
        v-else-if="commentPopover"
        :thread="!!commentPopover.id"
        :passage="popoverPassage"
        :posts="popoverPosts"
        :people="people"
        :editing="commentPopover.editing"
        @activate="commentPopover.id && pickComment(commentPopover.id)"
        @resolve="resolveComment"
        @reply="replyToComment"
        @edit="editPost"
        @delete="deletePost"
        @save="saveComment"
        @close="closeComment"
      />
    </div>
    <EditorMenu
      ref="editorMenu"
      :shown-comment="shownComment"
      @add-word="spelling.addWord"
      @add-to-project="spelling.addProjectWord"
      @ignore="spelling.ignore"
      @link="editLink"
      @copy-link="copyLink"
      @remove-link="unlink"
      @comment="commentOnSelection"
      @reply-comment="pickComment"
      @resolve-comment="resolveComment"
      @insert-picture="pictureInput?.click()"
      @paste-pictures="pastePictures"
      @picture-alt="askAlt"
      @view-picture="viewPicture"
      @save-picture="savePicture"
    />
    <!-- Insert › Picture…: pictures chosen from the disk. -->
    <input
      ref="pictureInput"
      type="file"
      accept="image/*"
      multiple
      class="hidden"
      data-picture-input
      @change="insertChosen"
    />
    <!-- The resolved comments' passages, drawn as no comment (`resolvedStyle`). -->
    <component :is="'style'" v-if="resolvedStyle" data-resolved-comments>{{
      resolvedStyle
    }}</component>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, nextTick, computed, ref, useId, watch } from 'vue'
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
import { NodeSelection, Plugin, TextSelection } from 'prosemirror-state'
import 'prosemirror-view/style/prosemirror.css'
import 'prosemirror-gapcursor/style/gapcursor.css'
import ScrollPanel from 'primevue/scrollpanel'

import FindBar from '@/components/common/FindBar.vue'
import EditorMenu from './EditorMenu.vue'
import LinkPopover from './LinkPopover.vue'
import LinkSuggestions from './LinkSuggestions.vue'
import PicturePopover from './PicturePopover.vue'
import TextBar from './TextBar.vue'
import CommentBar from './CommentBar.vue'
import { useApplicationState } from '@/composables/useApplicationState'
import { useKeyboardCover } from '@/composables/useKeyboardCover.js'
import { useScreenSize } from '@/composables/useScreenSize.js'
import { useSpelling } from '@/composables/useSpelling.js'
import { useEditor } from '@/composables/useEditor.js'
import { useFindKey } from '@/composables/useFindKey.js'
import { useLastFind } from '@/composables/useLastFind.js'
import {
  find,
  findAt,
  findNext,
  mark,
  replaceAll,
  replaceCurrent,
  searchOf,
} from '@/editor/search.js'
import { goneTo, takeUpMatch } from '@/composables/useProjectSearch.js'
import { isEmptyDocument } from '@/editor/state.js'
import { isShortcutsKey } from '@/editor/shortcuts.js'
import { useDocuments } from '@/composables/useDocuments'
import { useNarration } from '@/composables/useNarration'
import {
  authorOf,
  commentAround,
  commentRanges,
  dropMoves,
  keepMarkers,
  resolvedIds,
  shownIn,
  newCommentId,
  takesComment,
  threadIn,
  withThreadsOnly,
} from '@/editor/comments.js'
import {
  askReply,
  commentDraft,
  currentComment,
  dropDraft,
  goToComment,
  leaveComment,
  startDraft,
  takeUpComment,
  useComments,
} from '@/composables/useComments.js'
import { isMine, usePeople } from '@/cloud/people.js'
import { draftRange, withDraft } from '@/editor/commentDraft.js'
import { clipboardSerializer } from '@/editor/clipboard.js'
import { suggestionAround, suggestionOf, suggestionRanges } from '@/editor/suggestions.js'
import { useSidebarTab } from '@/composables/useSidebarTab.js'
import { useFocusMode } from '@/composables/useFocusMode.js'
import { TINT, skippedRanges, speakerRanges } from '@/tts/highlight.js'
import { linkAround, links, mapHrefs, removeLink, setLink } from '@/editor/links.js'
import { linkPicker, putLink, putName } from '@/editor/linkPicker.js'
import { useCopyLink } from '@/composables/useCopyLink.js'
import { headingAsked, takeHeading } from '@/composables/useEditorRequest.js'
import { entryAsked, keepPlace, takeEntry } from '@/composables/useContents.js'
import { headingsIn } from '@/editor/headings.js'
import { REST, placeAmong, placeFollower } from '@/utils/contents.js'
import { headingOf, namesHeading } from '@/utils/documentLinks.js'
import { formatCommand, formattingAt } from '@/editor/format.js'
import { insertPictures, pictures } from '@/editor/pictures.js'
import { downloadBlob } from '@/files/download.js'
import { useDocumentLinks } from '@/composables/useDocumentLinks.js'
import { usePictures } from '@/composables/usePictures.js'
import { isTextField } from '@/utils/focus.js'
import { showSideways } from '@/utils/codeBlocks.js'

/** @typedef {import('@/types/models.js').CommentThread} CommentThread */

/**
 * @typedef {Object} Props
 * @property {string} storyId - The ID of the current story
 * @property {string} documentId - The ID of the document being shown
 */
const props = defineProps({
  storyId: { type: String, required: true },
  documentId: { type: String, required: true },
})

/** `shortcuts`: the writer asked for the list of keys. */
const emit = defineEmits(['shortcuts'])

// The open documents. This component is keyed by document id and mounts a
// view over one of them; the document stays open, in the registry, when the
// view goes — closing is what closing a tab does.
const editor = useEditor()

// The story's document tree
const api = useDocuments(props.storyId)

// Links to its other documents, followed and made from this one.
const documentLinks = useDocumentLinks(props.storyId)
const { copyHref } = useCopyLink(props.storyId)

// Its pictures, its own and the project's, drawn, opened and taken in.
const documentPictures = usePictures(props.storyId)

const currentDocument = computed(() => api.get(props.documentId))

/** What the popovers are placed in. @type {import('vue').Ref<HTMLElement|null>} */
const host = ref(null)
/** Where the view mounts. @type {import('vue').Ref<HTMLElement|null>} */
const page = ref(null)
/** @type {import('vue').Ref<{ $el: HTMLElement }|null>} */
const scrollPanel = ref(null)
/** @type {EditorView|null} */
let view = null

/**
 * The link the caret is in, shown under it, or the field for making or
 * changing one. See `editor/links`.
 *
 * @type {import('vue').Ref<{ href: string, document?: string, left: number, top: number, editing: boolean, withText: boolean, text?: string }|null>}
 */
const linkPopover = ref(null)

/**
 * The typography plugin's spacing, tightened for drafting: its sizes are made
 * for reading articles, with lines 1.75 times the text and close to a blank
 * line between paragraphs. In WebKit the caret and a selection are as tall as
 * the line, so a shorter line shortens them too. The line height has to be
 * important to beat the sizes' own, which come later behind a breakpoint.
 */
const COMPACT = [
  'leading-normal!',
  'prose-p:my-[0.67em]',
  'prose-headings:mt-[1.2em] prose-headings:mb-[0.4em] [&>:first-child]:mt-0',
  'prose-ul:my-[0.67em] prose-ol:my-[0.67em] prose-li:my-[0.25em]',
  'prose-blockquote:my-[1em] prose-hr:my-[1.5em]',
].join(' ')

/** The element that scrolls, inside the scroll panel. */
const scroller = () => scrollPanel.value?.$el?.querySelector?.('.p-scrollpanel-content') ?? null

/**
 * On a phone, the comment the caret is in, shown in the bar as its thread, or
 * the field for writing a new one on a passage: `id` is null for a new one. `editing` is
 * the field, or the thread picked to be answered, which then holds the focus.
 * `from` and `to` are the passage. A change to the document from elsewhere
 * while it is picked puts it away, since the range may no longer be the
 * passage.
 *
 * @type {import('vue').Ref<{ id: string|null, from: number, to: number, left: number, top: number, editing: boolean }|null>}
 */
const commentPopover = ref(null)

/** What the comments do, on the document's row: see useComments. */
const comments = useComments(props.storyId)

/** This editor among any others on the page, for the styles that are its document's alone. */
const scope = useId()

/**
 * Whether a comment shows on its passage: it has a thread, and is not
 * resolved. A resolved comment's marker is in the text still, where the
 * caret, the pointer and the menus find nothing.
 *
 * @param {string} id
 * @returns {boolean}
 */
const shownComment = id => shownIn(currentDocument.value?.comments)(id)

/**
 * The style that draws a resolved comment's passage as no comment. Its
 * marker stays in the text, so that opening it again has nothing to look
 * for, and whether it shows is its thread's to say: so it is unstyled from
 * here, by its id, and resolving changes nothing in the document. The line
 * under the passage keeps its width, so no word moves.
 */
const resolvedStyle = computed(() => {
  const ids = resolvedIds(currentDocument.value?.comments)
  if (ids.length === 0) return ''
  const marks = ids.map(
    id => `[data-editor="${scope}"] .ProseMirror mark.comment[data-comment-id="${id}"]`
  )
  return `${marks.join(',')}{background-color:transparent!important;border-bottom-color:transparent!important;cursor:inherit!important}`
})

const people = usePeople(() => props.storyId)

/** The thread of the comment showing, as the row has it now. */
const popoverThread = computed(() =>
  commentPopover.value?.id ? comments.threadOf(props.documentId, commentPopover.value.id) : null
)
const popoverPosts = computed(() => popoverThread.value?.posts || [])

/** The words the comment showing is on, as they read. */
const popoverPassage = computed(() => {
  const shown = commentPopover.value
  if (!view || !shown?.id) return ''
  return view.state.doc.textBetween(shown.from, shown.to, ' ', ' ')
})

/**
 * The field for a new comment on a run of text: the selection, or the one
 * the comment button was offered on. None where there is nothing in it for a
 * comment to be on, so that nothing is written to be thrown away.
 *
 * @param {number} from
 * @param {number} to
 */
const commentOn = (from, to) => {
  if (!view || !takesComment(view.state.doc, from, to)) return false
  textBar.value = null
  linkPopover.value = null
  if (isMobile.value) {
    commentPopover.value = { id: null, from, to, editing: true, ...below(view, to, from) }
    return true
  }
  // On the desktop it is written in the Comments tab, on a passage the text
  // keeps tinted for it meanwhile. One at a time: one begun elsewhere goes.
  // The caret after the passage, so what is selected is not offered again.
  comments.cancelDraft()
  const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, to))
  view.dispatch(withDraft(tr, { from, to }))
  startDraft(props.documentId, view.state.doc.textBetween(from, to, ' ', ' '))
  showCommentsTab()
  return true
}

/** The Comments tab beside the text, out of focus mode, which has no sidebar. */
const showCommentsTab = () => {
  if (focusMode.focused.value) focusMode.leave()
  sidebarTab.show('comments')
}

const sidebarTab = useSidebarTab()
const focusMode = useFocusMode()

/**
 * Pick a comment on the text to answer it: on a phone its thread in the bar,
 * where it was showing, with the field to reply; on the desktop in the
 * Comments tab.
 *
 * @param {string} id
 */
const pickComment = id => {
  if (!view) return false
  const ranges = commentRanges(view.state.doc).filter(range => range.id === id)
  if (ranges.length === 0 || !shownComment(id)) return false
  // On the desktop the thread is answered in the Comments tab.
  if (!isMobile.value) {
    askReply(props.documentId, id)
    showCommentsTab()
    return true
  }
  const shown = commentPopover.value?.id === id ? commentPopover.value : null
  const place = shown
    ? { left: shown.left, top: shown.top }
    : below(view, view.state.selection.head)
  commentPopover.value = {
    id,
    from: shown ? shown.from : ranges[0].from,
    to: shown ? shown.to : ranges[ranges.length - 1].to,
    editing: true,
    ...place,
  }
  return true
}

/**
 * A new comment on the field's passage. Its marker goes on outside the undo
 * history: undone, it would leave its thread behind with nothing to be on,
 * and Resolve or Delete takes it off. None is made on a passage with nothing
 * in it to carry the marker.
 *
 * @param {string} text
 */
const saveComment = text => {
  const comment = commentPopover.value
  commentPopover.value = null
  if (!view || !comment || comment.id) return
  const type = view.state.schema.marks.comment
  const id = newCommentId()
  const tr = view.state.tr.addMark(comment.from, comment.to, type.create({ id }))
  if (!tr.docChanged) return
  comments.begin(props.documentId, id, text, view.state.doc.textBetween(comment.from, comment.to))
  // The caret after the passage, so what is selected is not offered again.
  tr.setSelection(TextSelection.create(tr.doc, comment.to)).setMeta('addToHistory', false)
  view.dispatch(tr)
  view.focus()
}

/**
 * The writer's answer to the comment showing; the thread stays picked.
 *
 * @param {string} text
 */
const replyToComment = text => {
  const id = commentPopover.value?.id
  if (id) comments.reply(props.documentId, id, text)
}

/**
 * One of the writer's posts on the comment showing, changed.
 *
 * @param {number} index
 * @param {string} text
 */
const editPost = (index, text) => {
  const id = commentPopover.value?.id
  if (id) comments.editPost(props.documentId, id, index, text)
}

/**
 * A post on the comment showing, deleted: the first deletes the comment, its
 * marker with it, and the rest just themselves.
 *
 * @param {number} index
 */
const deletePost = index => {
  const id = commentPopover.value?.id
  if (!id) return
  if (index === 0) {
    commentPopover.value = null
    comments.remove(props.documentId, id)
    view?.focus()
  } else comments.deletePost(props.documentId, id, index)
}

/**
 * Take a comment off; the passage stays as it is. The one showing, unless
 * the menu names another.
 *
 * @param {string} [id]
 */
const resolveComment = id => {
  const resolved = typeof id === 'string' ? id : commentPopover.value?.id
  commentPopover.value = null
  if (!view || !resolved) return
  comments.resolve(props.documentId, resolved)
}

/** @param {boolean} refocus - Back to the text, as Escape goes */
const closeComment = refocus => {
  commentPopover.value = null
  if (refocus) view?.focus()
}

/**
 * Whether the text has changed since the caret last moved. A passage can run
 * for a paragraph, and neither its comment nor a suggestion's buttons are to
 * sit over the line being written.
 */
let typing = false

/**
 * @param {import('prosemirror-state').EditorState} state
 * @param {import('prosemirror-state').EditorState} [prevState] - None for the focus coming or going
 */
const noteTyping = (state, prevState) => {
  if (prevState && state.doc !== prevState.doc) typing = true
  else if (!prevState || !state.selection.eq(prevState.selection)) typing = false
}

/**
 * On a phone, show the comment the caret is in, while the editor has the
 * focus and the writer is not typing; in a link, the link shows there
 * instead. On the desktop the Comments tab shows it. A field
 * being typed in stays, unless the text changed under it.
 *
 * @param {EditorView} editorView
 * @param {import('prosemirror-state').EditorState} [prevState] - None for the focus coming or going
 */
const showComment = (editorView, prevState) => {
  if (!isMobile.value) {
    commentPopover.value = null
    return
  }
  const { state } = editorView
  const changed = !!prevState && state.doc !== prevState.doc
  if (commentPopover.value?.editing) {
    if (changed) commentPopover.value = null
    return
  }
  const { selection } = state
  // A marker with no thread, or a resolved comment's, is no comment: there
  // is nothing to show.
  const around =
    selection.empty && editorView.hasFocus() && !typing && !linkAround(selection.$from)
      ? commentAround(selection.$from, shownComment)
      : null
  commentPopover.value = around
    ? { ...around, editing: false, ...below(editorView, selection.head, around.from) }
    : null
}

/**
 * Keep the current comment the one the writer is in: the caret moving into a
 * passage makes its comment current, already in view, and moving out lets it
 * go. Only the writer moving it, in the text — a click, an arrow key — and
 * not the caret carried along by an edit, so that a comment the list went to
 * stays current until they move on from it. Read off the view's update, once
 * the caret is where a click put it: marking the comment redraws the text,
 * and a redraw before then would put the caret back.
 *
 * @param {EditorView} editorView
 * @param {import('prosemirror-state').EditorState} prevState
 */
const followCaret = (editorView, prevState) => {
  const { doc, selection } = editorView.state
  const moved = doc === prevState.doc && !selection.eq(prevState.selection)
  if (!moved || !editorView.hasFocus()) return
  const id = selection.empty ? cardAt(selection.$from) : null
  const current = currentComment.value
  if (!id) leaveComment(props.documentId)
  else if (current?.documentId !== props.documentId || current.id !== id) {
    goToComment(props.documentId, id)
    takeUpComment(props.documentId)
  }
}

/**
 * The comment at a place in the text, or else the suggestion: the id of its
 * card in the list, while it has a thread to show there.
 *
 * @param {import('prosemirror-model').ResolvedPos} $pos
 * @returns {string|null}
 */
const cardAt = $pos => {
  const id = commentAround($pos, shownComment)?.id ?? suggestionAround($pos)
  return id && comments.threadOf(props.documentId, id) ? id : null
}

/**
 * A click on a comment or a suggestion turns the sidebar to the Comments
 * tab, where the caret going in shows its card. Only where the sidebar is
 * showing: opening a closed one would move the text under the click, and
 * focus mode has none. On a phone its thread is in the bar.
 *
 * @param {import('prosemirror-model').ResolvedPos} $pos - Where the click put the caret
 */
const clickedOn = $pos => {
  if (isMobile.value || focusMode.focused.value || !cardAt($pos)) return
  sidebarTab.show('comments', { open: false })
}

/**
 * Where the text bar is, the run of text it offers a comment on and to format
 * (none when `from` is `to`), what that text has, and the suggestion it
 * offers to accept or reject. Taken when it is shown, since a tap on it can
 * let go of a phone's selection.
 *
 * @type {import('vue').Ref<{right: number, top: number, from: number, to: number, formatting: import('@/editor/format.js').Formatting|null, suggestion: string|null}|null>}
 */
const textBar = ref(null)

/** Whether the mouse is down making a selection, which is offered once it lets go. */
let selecting = false

// Whether the drop coming in moves what is dragged (`dropMoves`), from the
// drop itself until the paste rule has read it; null otherwise.
/** @type {boolean|null} */
let dropping = null

/**
 * Offer what can be done with the text while the editor has the focus and no
 * comment is being written: a comment on the selected text and its
 * formatting, and the suggestion the selection is on accepted or rejected,
 * unless the writer is typing, or is in a link, whose own popover is there.
 * A selection of something other than text — a table's cells, the whole
 * document — is left to the shortcuts, and a picture has its own popover.
 *
 * @param {EditorView} editorView
 */
const showTextBar = editorView => {
  const { state } = editorView
  const { selection } = state
  const shown = !selecting && !commentPopover.value?.editing && editorView.hasFocus()
  const text = shown && selection instanceof TextSelection && !selection.empty
  const onText =
    selection instanceof TextSelection ||
    (selection instanceof NodeSelection && selection.node.type.name !== 'image')
  const id =
    shown && onText && !typing && !linkAround(selection.$from) ? suggestionOf(selection) : null
  const suggestion = id && comments.threadOf(props.documentId, id)?.suggestion ? id : null
  if (!text && !suggestion) {
    textBar.value = null
    return
  }
  const { from, to } = text ? selection : { from: selection.head, to: selection.head }
  const formatting = text ? formattingAt(state) : null
  textBar.value = { ...underEnd(editorView, to), from, to, formatting, suggestion }
}

/**
 * Where the text bar goes: its right edge at the end of the selection, and
 * its top under that line. The end is measured from the text before it, so
 * that a selection to the end of a wrapped line keeps to that line.
 *
 * @param {EditorView} editorView
 * @param {number} pos
 */
const underEnd = (editorView, pos) => {
  const box = /** @type {HTMLElement} */ (host.value).getBoundingClientRect()
  const at = editorView.coordsAtPos(pos, -1)
  return { right: at.right - box.left, top: at.bottom - box.top + 4 }
}

/**
 * Toggle or set a format on the selection the bar is on: see `editor/format`.
 * The bar stays, showing what the text now has.
 *
 * @param {string} id
 */
const format = id => {
  if (view) formatCommand(id)(view.state, view.dispatch)
}

const onMouseUp = () => {
  selecting = false
  // ProseMirror reads the selection the mouse left a moment after it lets go.
  requestAnimationFrame(() => view && showTextBar(view))
}

/**
 * Accept or reject the suggestion the bar is on. The caret stays in the
 * text, where undoing takes it back.
 *
 * @param {boolean} accepted
 */
const settleSuggestion = accepted => {
  const id = textBar.value?.suggestion
  textBar.value = null
  if (!id) return
  if (accepted) comments.accept(props.documentId, id)
  else comments.reject(props.documentId, id)
}

// While the narration is showing beside the editor, each speaker's lines are
// coloured in the text, and what the filters leave out is greyed.
// Decorations, so nothing is written into the document: the speakers are an
// overlay here as they are everywhere.
const narration = useNarration(props.storyId)
const { highlightSpeakers, compactText } = useApplicationState()

/** What the colouring is made from, or null while there is none to do. */
const highlight = computed(() => {
  if (narration.watching.value === 0) return null
  const speakers = (highlightSpeakers.value && currentDocument.value?.speakers) || []
  const filters = narration.filterPatterns.value
  if (speakers.length === 0 && filters.length === 0) return null
  return { speakers, voices: narration.voices.value, filters }
})

/** The last colouring, kept while neither the text nor its sources change. */
let drawn = { doc: null, source: null, set: DecorationSet.empty }

/** @param {import('prosemirror-state').EditorState} state */
const narrationColouring = state => {
  const source = highlight.value
  if (!source) return DecorationSet.empty
  if (drawn.doc !== state.doc || drawn.source !== source) {
    const ranges = speakerRanges(state.doc, source.speakers, source.voices)
    const skipped = skippedRanges(state.doc, source.filters)
    drawn = {
      doc: state.doc,
      source,
      set: DecorationSet.create(state.doc, [
        ...ranges.map(({ from, to, color, name }) =>
          Decoration.inline(from, to, {
            style: `background-color: ${color}${TINT}; border-radius: 0.2em;`,
            title: name,
            'data-speaker': name,
          })
        ),
        ...skipped.map(({ from, to }) =>
          Decoration.inline(from, to, { style: 'opacity: 0.4;', 'data-skipped': '' })
        ),
      ]),
    }
  }
  return drawn.set
}

/**
 * The speakers' colouring and the skipped text greyed, and while the link or
 * comment field is open, the text it is on: the focus is in the field, and
 * the selection would not show. A document with nothing in it shows where to
 * start.
 *
 * @param {import('prosemirror-state').EditorState} state
 */
const decorations = state => {
  let set = currentMarking(state, narrationColouring(state))
  // A copy: adding them to a set takes the array apart.
  const titles = commentTitles(state)
  if (titles.length > 0) set = set.add(state.doc, [...titles])
  if (isEmptyDocument(state.doc)) {
    set = set.add(state.doc, [
      Decoration.node(0, state.doc.firstChild.nodeSize, {
        class: 'placeholder',
        'data-placeholder': PLACEHOLDER,
      }),
    ])
  }
  const target = fieldTarget(state)
  if (!target) return set
  return set.add(state.doc, [Decoration.inline(target.from, target.to, { class: 'field-target' })])
}

/** What an empty document shows, in the line the writing starts on. */
const PLACEHOLDER = 'Start writing…'

/**
 * What the open field acts on: the comment field's passage, or the
 * selection the link field will link.
 *
 * @param {import('prosemirror-state').EditorState} state
 * @returns {{from: number, to: number}|null}
 */
const fieldTarget = state => {
  if (commentPopover.value?.editing) return commentPopover.value
  const { from, to } = state.selection
  return linkPopover.value?.editing && from !== to ? { from, to } : null
}

/**
 * The comment gone to last, marked over its highlight while it is this
 * document's: the one the comments list picked, or the one the caret is in.
 * A suggestion is marked the same way, a block of one around the block.
 *
 * @param {import('prosemirror-state').EditorState} state
 * @param {DecorationSet} set
 */
const currentMarking = (state, set) => {
  const current = currentComment.value
  if (current?.documentId !== props.documentId) return set
  const ranges = commentRanges(state.doc).filter(range => range.id === current.id)
  const suggested = ranges.length
    ? []
    : suggestionRanges(state.doc).filter(range => range.id === current.id)
  if (ranges.length === 0 && suggested.length === 0) return set
  return set.add(state.doc, [
    ...ranges.map(range => Decoration.inline(range.from, range.to, { class: 'comment-current' })),
    ...suggested.map(range =>
      range.block
        ? Decoration.node(range.from, range.to, { class: 'suggestion-current' })
        : Decoration.inline(range.from, range.to, { class: 'suggestion-current' })
    ),
  ])
}

/** The comments' hover text, kept while neither the text nor the threads change. */
let titled = {
  doc: /** @type {any} */ (null),
  threads: /** @type {any} */ (null),
  decorations: /** @type {Decoration[]} */ ([]),
}

/**
 * What has been said on each comment, shown on hovering over its passage:
 * the thread is on the document's row, not in the mark, so it is laid over
 * the text as the narration's colours are. Where comments overlap, the
 * words show every thread they are under, in the order their passages
 * start: one title would hide the others.
 *
 * @param {import('prosemirror-state').EditorState} state
 * @returns {Decoration[]}
 */
const commentTitles = state => {
  const threads = currentDocument.value?.comments
  if (titled.doc === state.doc && titled.threads === threads) return titled.decorations
  const shown = shownIn(threads)
  const ranges = threads ? commentRanges(state.doc).filter(range => shown(range.id)) : []
  const cuts = [...new Set(ranges.flatMap(range => [range.from, range.to]))].sort((a, b) => a - b)
  /** @type {Decoration[]} */
  const decorations = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]]
    const over = ranges.filter(range => range.from <= from && range.to >= to)
    if (over.length === 0) continue
    const title = over
      .map(range => titleOf(/** @type {CommentThread} */ (threadIn(threads, range.id))))
      .join('\n\n―\n\n')
    decorations.push(Decoration.inline(from, to, { title }))
  }
  titled = { doc: state.doc, threads, decorations }
  return decorations
}

/**
 * A thread as hover text: each post, named once anyone but the writer is in it.
 *
 * @param {CommentThread} thread
 * @returns {string}
 */
const titleOf = thread => {
  const named = thread.posts.length > 1 || thread.posts.some(post => !isMine(post, people.value))
  return thread.posts
    .map(post => (named ? `${authorOf(post, people.value)}: ` : '') + post.text)
    .join('\n\n')
}

// A reply or an edit to what was said changes the hover text, and the text
// does not change with it.
watch(
  () => currentDocument.value?.comments,
  () => view?.setProps({ decorations })
)

/**
 * Bring the current comment into view when it was gone to in this document
 * and nothing has yet: the list picked it with the document showing, or the
 * going opened the document.
 */
const goToCurrent = () => {
  if (!view) return
  const going = takeUpComment(props.documentId)
  if (!going) return
  const { doc } = view.state
  const range =
    commentRanges(doc).find(range => range.id === going.id) ??
    suggestionRanges(doc).find(range => range.id === going.id)
  if (range) bringIntoView(range.from)
}

watch(currentComment, () => {
  view?.setProps({ decorations })
  goToCurrent()
})

// The colouring changes from outside the editor — a speaker given, a voice
// recoloured, the panel closed — and the view is told to look again, as it
// is when the link or comment field opens or closes.
watch(highlight, () => view?.setProps({ decorations }))
watch([() => !!linkPopover.value?.editing, () => !!commentPopover.value?.editing], () =>
  view?.setProps({ decorations })
)

// The checker's underlines, where it is on; the browser's own where it is
// not. See `editor/spelling`.
const spelling = useSpelling(props.storyId)

/**
 * The editor's own element's, read again whenever the view updates. The room
 * above the text is the panel's to set, more of it in focus mode; the room
 * under it lets its last line come up to the middle of the screen, and no
 * further, so a short document has nothing to scroll. With the checker on,
 * the browser neither underlines nor corrects: Safari would correct as the
 * writer types. Every list item holds a paragraph, so what an item holds has
 * no margins of its own, or every list would be spaced as a loose one, its
 * items as far apart as paragraphs.
 */
const attributes = () => ({
  class: `flex-1 prose font-sans dark:prose-invert sm:prose lg:prose-lg [&_li>*]:my-0 focus:outline-none pt-[var(--page-top,1rem)] pb-[50vh] ${compactText.value ? COMPACT : ''}`,
  ...(spelling.on.value ? { spellcheck: 'false', autocorrect: 'off' } : {}),
})
watch([compactText, spelling.on], () => view?.setProps({ attributes }))

/** @type {import('vue').Ref<HTMLElement|null>} */
const root = ref(null)

const { isMobile } = useScreenSize()
/** How much of the editor the keyboard covers, which iOS lets it. */
const covered = useKeyboardCover(root)

/** The phone's comment bar is up: the buttons, a comment, or the field. */
const barShown = computed(() => isMobile.value && !!(textBar.value || commentPopover.value))

/**
 * What the bar holds, for keeping what it is about in sight above it: the
 * bar takes the bottom of the screen, and the text scrolls over less.
 */
const inBar = computed(() => {
  if (!isMobile.value) return ''
  if (commentPopover.value) return commentPopover.value.editing ? 'field' : 'comment'
  return textBar.value ? 'buttons' : ''
})
watch(inBar, holds => {
  if (holds) nextTick(() => view?.dispatch(view.state.tr.scrollIntoView()))
})

/** @type {import('vue').Ref<{ focus: () => void }|null>} */
const findBar = ref(null)
const finding = ref(false)
const { query, matchCase, wholeWord, replacement } = useLastFind()

/** The search the document holds, while the find is open. */
const search = computed(() => {
  const state = editor.stateOf(props.documentId)
  return finding.value && state ? searchOf(state) : null
})

/**
 * Bring a place in the text into view, a third of the way down, unless it is
 * well in view already. ProseMirror would scroll it only as far as the edge.
 *
 * @param {number} pos
 */
const bringIntoView = pos => {
  const element = scroller()
  if (!view || !element) return
  // Sideways first, where it is past the edge of a block that doesn't wrap.
  showSideways(view.domAtPos(pos).node, view.coordsAtPos(pos))
  const at = view.coordsAtPos(pos)
  const box = element.getBoundingClientRect()
  const margin = Math.min(48, box.height / 4)
  if (at.top >= box.top + margin && at.bottom <= box.bottom - margin) return
  element.scrollTop += at.top - box.top - box.height / 3
}

/** Bring the match the writer is on into view. */
const reveal = () => {
  const found = search.value
  const match = found?.matches[found.current]
  if (match) bringIntoView(match.from)
}

/**
 * Run a search command against the document, through the view, so that a
 * replacement keeps a previewed tab as an edit would. Then show where it left
 * the writer.
 *
 * @param {import('prosemirror-state').Command} command
 */
const run = command => {
  if (!view) return
  command(view.state, view.dispatch)
  reveal()
}

/** @param {string} text */
const lookFor = text => {
  query.value = text
  run(find(text, { matchCase: matchCase.value, wholeWord: wholeWord.value }))
}

/**
 * Look for the same thing another way.
 * @param {{matchCase?: boolean, wholeWord?: boolean}} change
 */
const refine = change => {
  if ('matchCase' in change) matchCase.value = change.matchCase
  if ('wholeWord' in change) wholeWord.value = change.wholeWord
  lookFor(query.value)
}

/** @param {1|-1} direction */
const step = direction => run(findNext(direction))

/**
 * Open the find, or go back to it, looking for what is selected if that is a
 * few words on one line, and otherwise for what was looked for last, in this
 * document or another. What is selected is gone to; what was looked for last
 * is only marked, and the writer stays where they are until Enter or typing
 * takes them to a match.
 *
 * @returns {boolean}
 */
const openFind = () => {
  if (!view) return false
  const { from, to } = view.state.selection
  const selected = view.state.doc.textBetween(from, to, '\n')
  const picked = selected && !selected.includes('\n') && selected.length <= 200
  finding.value = true
  if (picked) lookFor(selected)
  else run(mark(query.value, { matchCase: matchCase.value, wholeWord: wholeWord.value }))
  nextTick(() => findBar.value?.focus())
  return true
}

/** Put the find away, with the caret on the match the writer was on. */
const closeFind = () => {
  if (!finding.value) return
  finding.value = false
  if (!view) return
  find('')(view.state, view.dispatch)
  view.focus()
}

/**
 * Go to a match the project's search picked in this document, when it was
 * picked with the document showing or the picking opened it: the find opens
 * on its query, on that match. The focus stays where it is. It is brought
 * into view once the find has taken its room above the text, and a view
 * just made has been laid out.
 */
const goToMatch = () => {
  if (!view) return
  const match = takeUpMatch(props.documentId)
  if (!match) return
  query.value = match.query
  matchCase.value = !!match.options.matchCase
  wholeWord.value = !!match.options.wholeWord
  finding.value = true
  findAt(match.query, match.options, match.index)(view.state, view.dispatch)
  nextTick(() => requestAnimationFrame(reveal))
}
watch(goneTo, goToMatch)

useFindKey(() => root.value, openFind)
defineExpose({ openFind })

/** @type {import('vue').Ref<InstanceType<typeof EditorMenu>|null>} */
const editorMenu = ref(null)

/**
 * A right-click opens the editor's menu; with Shift, the browser's.
 *
 * @param {MouseEvent} event
 */
const openMenu = event => {
  if (view) editorMenu.value?.open(view, event)
}

/**
 * The picture selected, shown under it with its alt text, which the field
 * changes. `editing` while the field has the focus, when the editor has not.
 * See `editor/pictures`.
 *
 * @type {import('vue').Ref<{ pos: number, alt: string, left: number, top: number, editing: boolean }|null>}
 */
const picturePopover = ref(null)

/** @type {import('vue').Ref<HTMLInputElement|null>} */
const pictureInput = ref(null)

/**
 * The picture the selection is, if it is one.
 *
 * @param {EditorView} editorView
 * @returns {{ pos: number, node: import('prosemirror-model').Node }|null}
 */
const selectedPicture = editorView => {
  const { selection } = editorView.state
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'image') return null
  return { pos: selection.from, node: selection.node }
}

/**
 * Show the picture selected, while the editor has the focus or the field is
 * asked for. A field being typed in stays.
 *
 * @param {EditorView} editorView
 * @param {boolean} [editing] - With the field taking the focus
 */
const showPicture = (editorView, editing = false) => {
  if (picturePopover.value?.editing && !editing) return
  const picked = editing || editorView.hasFocus() ? selectedPicture(editorView) : null
  const dom = picked && /** @type {HTMLElement|null} */ (editorView.nodeDOM(picked.pos))
  if (!picked || !dom || !host.value) {
    picturePopover.value = null
    return
  }
  const box = host.value.getBoundingClientRect()
  const rect = dom.getBoundingClientRect()
  picturePopover.value = {
    pos: picked.pos,
    alt: picked.node.attrs.alt || '',
    left: rect.left - box.left,
    top: rect.bottom - box.top + 4,
    editing,
  }
}

/**
 * Give the picture the field's alt text; none takes it off.
 *
 * @param {string} alt
 * @param {boolean} back - To the text, as Enter goes
 */
const applyAlt = (alt, back) => {
  const shown = picturePopover.value
  picturePopover.value = null
  if (!view || !shown) return
  const node = view.state.doc.nodeAt(shown.pos)
  if (node?.type.name === 'image' && (node.attrs.alt || '') !== alt) {
    // Selected still: a new node in its place would otherwise leave the caret beside it.
    const tr = view.state.tr.setNodeMarkup(shown.pos, null, { ...node.attrs, alt: alt || null })
    view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, shown.pos)))
  }
  if (back) view.focus()
}

/** @param {boolean} back - To the text, as Escape goes */
const closePicture = back => {
  picturePopover.value = null
  if (back) view?.focus()
}

/** The picture selected at its own size, from the popover or the menu. */
const viewPicture = () => {
  const picked = view && selectedPicture(view)
  if (picked) documentPictures.open(picked.node.attrs.src, props.documentId, picked.node.attrs.alt)
}

/**
 * The picture selected, downloaded under its name, from the menu. A picture
 * whose bytes are missing saves nothing.
 */
const savePicture = async () => {
  const picked = view && selectedPicture(view)
  if (!picked) return
  const found = await documentPictures.bytesOf(picked.node.attrs.src, props.documentId)
  if (found) downloadBlob(found.blob, found.name)
}

/** Make a picture this document's own, and say its path. */
const takePicture = (/** @type {Blob} */ blob, /** @type {string|undefined} */ name) =>
  documentPictures.take(props.documentId, blob, name)

/** The field for the selected picture's alt text, from the menu. */
const askAlt = () => {
  if (view) showPicture(view, true)
}

/**
 * Pictures from the clipboard, from the menu's Paste, put in at the selection.
 *
 * @param {Blob[]} pictures
 */
const pastePictures = pictures => {
  if (view) insertPictures(view, pictures, takePicture)
}

/** Pictures chosen from the disk with Insert › Picture…, put in at the selection. */
const insertChosen = () => {
  const input = pictureInput.value
  const files = [...(input?.files || [])].filter(file => file.type.startsWith('image/'))
  if (input) input.value = ''
  if (!view || files.length === 0) return
  insertPictures(view, files, takePicture)
  view.focus()
}

/** The comment field for what is selected, from the menu. */
const commentOnSelection = () => {
  if (view) commentOn(view.state.selection.from, view.state.selection.to)
}

/**
 * Where in the page a popover goes: under the line `pos` is on, and from
 * `from` if that starts on the same line, as the start of a link does.
 *
 * @param {EditorView} editorView
 * @param {number} pos
 * @param {number} [from]
 */
const below = (editorView, pos, from = pos) => {
  const box = /** @type {HTMLElement} */ (host.value).getBoundingClientRect()
  const at = editorView.coordsAtPos(pos)
  const start = editorView.coordsAtPos(from)
  const left = start.bottom > at.top ? start.left : at.left
  return { left: left - box.left, top: at.bottom - box.top + 4 }
}

/**
 * Show the link the caret is in, while the editor has the focus. A field
 * being typed in stays.
 *
 * @param {EditorView} editorView
 */
const showLink = editorView => {
  if (linkPopover.value?.editing || linkMenuOpen) return
  const { selection } = editorView.state
  const around = selection.empty && editorView.hasFocus() ? linkAround(selection.$from) : null
  // A link to another document reads as the document's name, and its
  // heading's; one to a heading in this one, as the heading's.
  const linked = around ? documentLinks.target(around.href, props.documentId) : null
  const heading = around ? headingOf(around.href) : ''
  const named = !linked
    ? ''
    : linked.id === props.documentId && heading
      ? heading
      : [api.displayTitle(linked), heading].filter(Boolean).join(' › ')
  linkPopover.value = around
    ? {
        href: around.href,
        document: named,
        editing: false,
        withText: false,
        ...below(editorView, selection.head, around.from),
      }
    : null
}

/**
 * The field for the link at the selection: Mod-K, or Edit. A link the caret
 * is in comes with its words, to change as well as where it goes; a new one
 * with nothing selected asks for its words.
 */
const editLink = () => {
  if (!view) return
  const { selection } = view.state
  const around = linkAround(selection.$from)
  const inLink = selection.empty && !!around
  linkPopover.value = {
    href: around?.href ?? '',
    editing: true,
    withText: selection.empty,
    text: inLink && around ? view.state.doc.textBetween(around.from, around.to) : '',
    ...below(view, selection.to, selection.empty ? around?.from : selection.from),
  }
}

/**
 * Make or change the link; an empty address takes it off.
 *
 * @param {{ href: string, text: string }} link
 */
const applyLink = ({ href, text }) => {
  linkPopover.value = null
  if (!view) return
  const address = documentLinks.addressFor(href, props.documentId)
  if (address) setLink(address, text.trim())(view.state, view.dispatch)
  else removeLink(view.state, view.dispatch)
  view.focus()
}

const unlink = () => {
  if (view) removeLink(view.state, view.dispatch)
}

/** @param {boolean} refocus - Back to the text, as Escape goes */
const closeLink = refocus => {
  linkPopover.value = null
  if (refocus) view?.focus()
}

/** The link the caret is in, onto the clipboard: from the popover, or the menu. */
const copyLink = () => {
  if (!view) return
  const around = linkAround(view.state.selection.$from)
  if (around) {
    copyHref(around.href, props.documentId, view.state.doc.textBetween(around.from, around.to))
  }
}

/** Whether the popover's own menu is open, which keeps the popover showing. */
let linkMenuOpen = false

/**
 * The popover's menu opened, or put away: back to the text then, the link
 * still showing, unless what was picked asked for the field.
 * @param {boolean} open
 */
const onLinkMenu = open => {
  linkMenuOpen = open
  if (!open && !linkPopover.value?.editing) view?.focus()
}

/**
 * What `[[` offers, under it, while the caret is after one: see
 * `editor/linkPicker`.
 *
 * @type {import('vue').Ref<{ picking: import('@/editor/linkPicker.js').Picking, entries: import('@/composables/useDocumentLinks.js').LinkSuggestion[], active: number, left: number, top: number }|null>}
 */
const picker = ref(null)
const pickerId = `link-picker-${props.documentId}`

/**
 * @param {EditorView} editorView
 * @param {import('@/editor/linkPicker.js').Picking|null} picking
 */
const showPicker = (editorView, picking) => {
  const entries = picking ? documentLinks.suggest(picking.query, props.documentId) : []
  if (!picking || entries.length === 0) {
    picker.value = null
    return
  }
  const was = picker.value
  const same = was?.picking.from === picking.from && was?.picking.query === picking.query
  picker.value = {
    picking,
    entries,
    active: same && was ? Math.min(was.active, entries.length - 1) : 0,
    ...below(editorView, picking.to, picking.from),
  }
}

/**
 * A key for the list `[[` opened.
 * @param {'up'|'down'|'pick'|'complete'} key
 * @returns {boolean} Whether it showed, to take it
 */
const pickerKey = key => {
  const shown = picker.value
  if (!shown) return false
  if (key === 'complete') {
    const entry = shown.entries[shown.active]
    const name = entry && documentLinks.completion(entry, props.documentId)
    if (view && name) putName(view, shown.picking, name)
    else pickLink(shown.active)
    return true
  }
  if (key === 'pick') {
    pickLink(shown.active)
    return true
  }
  const count = shown.entries.length
  shown.active = (shown.active + (key === 'down' ? 1 : count - 1)) % count
  return true
}

/** @param {number} index */
const pickLink = index => {
  const shown = picker.value
  const entry = shown?.entries[index]
  if (!view || !shown || !entry) return
  picker.value = null
  putLink(view, shown.picking, { href: entry.href, words: entry.title })
}

/**
 * Go to the heading a link asked for in this document, once it shows: the
 * caret at its start, and it brought into view.
 */
const goToHeading = () => {
  if (!view) return
  const words = takeHeading(props.documentId)
  if (!words) return
  let found = -1
  view.state.doc.descendants((node, pos) => {
    if (found >= 0) return false
    if (node.type.name === 'heading' && namesHeading(words, node.textContent)) found = pos + 1
    return !node.isTextblock
  })
  if (found < 0) return
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, found)))
  view.focus()
  nextTick(() => requestAnimationFrame(() => bringIntoView(found)))
}
watch(headingAsked, goToHeading)

/**
 * Where a heading is on the screen.
 *
 * @param {import('@/editor/headings.js').DocHeading} heading
 * @returns {number} Its top, in the window
 */
const topOf = heading => {
  const dom = view?.nodeDOM(heading.pos)
  if (dom instanceof window.HTMLElement) return dom.getBoundingClientRect().top
  return view?.coordsAtPos(heading.pos + 1).top ?? 0
}

/**
 * Tells the contents which heading the writer is under as the page scrolls:
 * the last one that has come up to a line near the top of it.
 */
const following = placeFollower({
  scroller,
  under: line => {
    if (!view) return null
    const headings = headingsIn(view.state.doc)
    return placeAmong(headings.length, at => topOf(headings[at]), line)
  },
  tell: index => keepPlace(props.documentId, index),
})

/**
 * Go to the heading the contents asked for in this document, once it shows:
 * the caret at its start, and the heading at the top of the page.
 */
const goToEntry = () => {
  if (!view) return
  const index = takeEntry(props.documentId)
  if (index === null) return
  const heading = headingsIn(view.state.doc)[index]
  if (!heading) return
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, heading.pos + 1)))
  view.focus()
  nextTick(() =>
    requestAnimationFrame(() => {
      const element = scroller()
      if (!view || !element) return
      element.scrollTop += topOf(heading) - element.getBoundingClientRect().top - REST
      following.restAt(index)
    })
  )
}
watch(entryAsked, goToEntry)

/** The tab going to the background is the last chance to write the document out. */
const onVisibilityChange = () => {
  if (document.hidden) editor.flush(props.documentId)
}

let alive = true

onMounted(async () => {
  // Ensure data is ready first (prevents races)
  await api.init()
  if (!alive || !page.value) return

  const id = props.documentId
  // A marker with no thread is no comment, and opens as its passage alone.
  const state = editor.open(
    id,
    withThreadsOnly(currentDocument.value?.content || '', currentDocument.value?.comments)
  )
  view = new EditorView(page.value, {
    state,
    clipboardSerializer: clipboardSerializer(state.schema),
    plugins: [
      links({
        edit: editLink,
        open: href => documentLinks.open(href, props.documentId),
        update: showLink,
        relink: href => documentLinks.pastedHref(href, props.documentId),
      }),
      linkPicker({ update: showPicker, key: pickerKey }),
      pictures({
        describe: src => documentPictures.describe(src, props.documentId),
        open: node => documentPictures.open(node.attrs.src, props.documentId, node.attrs.alt),
        take: takePicture,
        adopt: src => documentPictures.adopt(props.documentId, src),
      }),
      new Plugin({
        view: () => ({
          update: (editorView, prevState) => {
            noteTyping(editorView.state, prevState)
            showPicture(editorView)
            showTextBar(editorView)
            showComment(editorView, prevState)
            followCaret(editorView, prevState)
            // A heading made, or text above one, moves which the writer is under.
            if (editorView.state.doc !== prevState.doc) following.moved()
            // A new comment whose passage has been deleted has nothing to be on.
            if (commentDraft.value?.documentId === id && !draftRange(editorView.state)) dropDraft()
          },
        }),
      }),
    ],
    decorations,
    // A pasted comment comes with its marker while its thread is this
    // document's and its passage is not here already: a cut and paste moves
    // it, and a copy, or text from another document, comes as words alone.
    // A drag that moves its passage moves it too, a move by the key held as
    // it is dropped (`dropping`, noted as the drop comes in below). Open or
    // resolved: a resolved comment's marker goes where its words go. A
    // suggestion's marks are kept or taken off by the same rule, while it is
    // open: one settled since it was copied stays settled. Taken off, they
    // leave both its halves as plain words: what it would take out, then
    // what it would put in.
    //
    // A link goes on the clipboard as a path from the top of the project, and
    // comes off it written from the document it is pasted into, which may be
    // in another folder. A picture another document has comes as a copy of
    // its own (`pictures` above).
    transformPasted: (slice, editorView) => {
      const threads = currentDocument.value?.comments
      const moving = !!editorView.dragging && (dropping ?? editorView.dragging.move)
      dropping = null
      const { doc } = editorView.state
      const here = new Set([...commentRanges(doc), ...suggestionRanges(doc)].map(({ id }) => id))
      const kept = keepMarkers(slice, (markerId, suggestion) => {
        const thread = threadIn(threads, markerId)
        const its =
          !!thread &&
          !!thread.suggestion === suggestion &&
          (!suggestion || thread.status === 'open')
        return its && (moving || !here.has(markerId))
      })
      return mapHrefs(kept, href => documentLinks.pastedHref(href, props.documentId))
    },
    transformCopied: slice =>
      mapHrefs(slice, href => documentLinks.copiedHref(href, props.documentId)),
    dispatchTransaction: tr => {
      editor.dispatch(id, tr)
      // Writing in a preview is keeping it.
      if (tr.docChanged) api.keep(id)
    },
    attributes,
    handleDOMEvents: {
      drop: (_editorView, event) => {
        dropping = dropMoves(event)
        return false
      },
      blur: (editorView, event) => {
        editor.flush(id)
        textBar.value = null
        noteTyping(editorView.state)
        showComment(editorView)
        // Into the picture's field, the picture stays shown, to be named.
        const into = /** @type {Element|null} */ (event.relatedTarget)
        if (into?.closest?.('[data-picture-popover]')) showPicture(editorView, true)
        else showPicture(editorView)
        return false
      },
      focus: editorView => {
        noteTyping(editorView.state)
        showPicture(editorView)
        showTextBar(editorView)
        showComment(editorView)
        return false
      },
      mousedown: () => {
        selecting = true
        window.addEventListener('mouseup', onMouseUp, { once: true })
        return false
      },
    },
    // A click, and not a drag or a shift-click, which select.
    handleClick: (editorView, pos) => {
      clickedOn(editorView.state.doc.resolve(pos))
      return false
    },
    // Mod-Shift-M comments on the selection, or picks the comment the caret
    // is in, to answer it. The editor's to catch, since the mark and the selection live in
    // the view's state. Mod-/ asks for the list of keys.
    handleKeyDown: (editorView, event) => {
      if (isShortcutsKey(event)) {
        event.preventDefault()
        emit('shortcuts')
        return true
      }
      const mod = event.metaKey || event.ctrlKey
      if (!mod || !event.shiftKey || event.key.toLowerCase() !== 'm') return false
      const { selection } = editorView.state
      const around = selection.empty ? commentAround(selection.$from, shownComment) : null
      const opened = around ? pickComment(around.id) : commentOn(selection.from, selection.to)
      if (opened) event.preventDefault()
      return opened
    },
  })
  editor.attach(id, view)
  document.addEventListener('visibilitychange', onVisibilityChange)
  // The caret comes here, unless the writer is typing somewhere else — naming
  // this very document in the tree, say — in which case it stays there; or
  // unless the document only came forward for the one before being deleted.
  if (!isTextField() && api.takesCaret(props.documentId)) view.focus()

  // A tab coming back is scrolled to where it was left. The content has to be
  // laid out first for the height to be there to scroll to.
  await nextTick()
  const element = scroller()
  if (element) element.scrollTop = editor.scrollTop(id)
  goToCurrent()
  goToMatch()
  goToHeading()
  goToEntry()
  element?.addEventListener('scroll', following.moved, { passive: true })
  following.moved()
})

onBeforeUnmount(() => {
  alive = false
  document.removeEventListener('visibilitychange', onVisibilityChange)
  window.removeEventListener('mouseup', onMouseUp)
  const id = props.documentId
  const element = scroller()
  if (element) editor.rememberScroll(id, element.scrollTop)
  element?.removeEventListener('scroll', following.moved)
  following.stop()
  editor.flush(id)
  // The search goes with the find, which is this view's: the document stays
  // open without it.
  if (finding.value && view) find('')(view.state, view.dispatch)
  editor.attach(id, null)
  view?.destroy()
  view = null
})
</script>

<style>
/* Where a drag will put what it carries: a picture, words, a document's link. */
.editor-drop-cursor {
  background-color: var(--p-primary-color);
}

/* An empty document's first line says where to start, in the text's own
   colour faded, and takes up no room of its own. */
.ProseMirror .placeholder::before {
  content: attr(data-placeholder);
  float: left;
  height: 0;
  pointer-events: none;
  color: color-mix(in srgb, currentColor 40%, transparent);
}

/* Text the model is still writing at the end (editor/streaming): an empty
   document's one line gives way to it, as the append will replace it, and
   its first block sits where the document's first would. */
.ProseMirror .streaming-hidden {
  display: none;
}
.ProseMirror .streaming-hidden + .streaming-text > :first-child {
  margin-top: 0;
}

/* A commented passage: marked in the text, with the comment on hover. */
.ProseMirror mark.comment {
  background-color: color-mix(in srgb, var(--color-comment) 20%, transparent);
  border-bottom: 2px solid color-mix(in srgb, var(--color-comment) 30%, transparent);
  border-radius: 0.15em;
  color: inherit;
  cursor: pointer;
  padding: 0;
}
.dark .ProseMirror mark.comment {
  background-color: color-mix(in srgb, var(--color-comment) 30%, transparent);
}
/* A comment inside another: the tints add up, and the edges are the outer's. */
.ProseMirror mark.comment mark.comment {
  border-radius: 0;
  padding: 0;
}
.ProseMirror mark.comment:hover {
  background-color: color-mix(in srgb, var(--color-comment) 30%, transparent);
}
.dark .ProseMirror mark.comment:hover {
  background-color: color-mix(in srgb, var(--color-comment) 45%, transparent);
}
/* What the spelling checker found: a misspelling, and grammar. */
.ProseMirror .spelling-error,
.ProseMirror .grammar-error {
  text-decoration-line: underline;
  text-decoration-style: wavy;
  text-decoration-thickness: 1px;
  text-decoration-skip-ink: none;
  text-underline-offset: 0.2em;
}
.ProseMirror .spelling-error {
  text-decoration-color: rgb(239 68 68);
}
.ProseMirror .grammar-error {
  text-decoration-color: rgb(59 130 246);
}

/* A picture: as wide as the column at most and not taller than most of the
   window, its room kept from its size while it loads. Not the typography's
   margins, which are for a picture between paragraphs. */
.ProseMirror .picture {
  display: inline-block;
  max-width: 100%;
  vertical-align: bottom;
  border-radius: 0.25rem;
}
.ProseMirror .picture img {
  display: block;
  margin: 0;
  max-width: 100%;
  max-height: 70vh;
  width: auto;
  height: auto;
  border-radius: inherit;
}
.ProseMirror .picture[style] img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.ProseMirror .picture.picture-loading {
  min-width: 4em;
  min-height: 3em;
  background-color: color-mix(in srgb, currentColor 6%, transparent);
}
.ProseMirror .picture.ProseMirror-selectednode {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 2px;
}
/* A paragraph that is only a picture is a figure. */
.ProseMirror .figure {
  text-align: center;
}
/* A diagram (see editor/diagrams): its picture, in the middle of the column
   and no wider than it. Its text is out of sight until it is open, or while
   there is nothing drawn of it, or Mermaid can't read it, when what is wrong
   is said under the text and the last picture drawn is faded. */
.ProseMirror .diagram-block {
  margin: 1.25em 0;
  border-radius: 0.25rem;
}
.ProseMirror .diagram-shown {
  cursor: pointer;
}
.ProseMirror .diagram-shown img {
  margin: 0 auto;
}
.ProseMirror .diagram-block > pre {
  display: none;
  margin: 0;
}
.ProseMirror .diagram-block:is(.diagram-open, .diagram-waiting, .diagram-error) > pre {
  display: block;
}
.ProseMirror .diagram-shown:not(:empty) + pre {
  margin-top: 0.75em;
}
.ProseMirror .diagram-error > .diagram-shown {
  opacity: 0.4;
}
.ProseMirror .diagram-note {
  display: none;
  margin-top: 0.4em;
  font-size: 0.875em;
  color: rgb(220 38 38);
}
.ProseMirror .diagram-error > .diagram-note:not(:empty) {
  display: block;
}
.ProseMirror .diagram-block.ProseMirror-selectednode {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 2px;
}
/* A formula (see editor/formulas): typeset, outlined when selected, and its
   TeX in a field in its place while it is open, the formula typeset under
   it. One in a sentence shows that under the line, over the text below; one
   of its own, in the column. Its TeX as written while KaTeX loads, and in
   red when KaTeX can't read it. */
.ProseMirror .formula {
  border-radius: 0.25rem;
}
.ProseMirror .formula-block {
  margin: 1.25em 0;
  text-align: center;
}
.ProseMirror .formula-block .katex-display {
  margin: 0;
}
.ProseMirror .formula.ProseMirror-selectednode {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 2px;
}
.ProseMirror .formula.formula-editing {
  position: relative;
  outline: none;
}
.ProseMirror .formula.formula-editing > .formula-shown {
  display: none;
}
.ProseMirror .formula-shown:empty {
  display: inline-block;
  min-width: 1.5em;
  min-height: 1em;
  border: 1px dashed color-mix(in srgb, currentColor 35%, transparent);
  border-radius: 0.25rem;
  vertical-align: middle;
}
.ProseMirror .formula-waiting,
.ProseMirror .formula-error {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.875em;
}
.ProseMirror .formula-waiting {
  color: color-mix(in srgb, currentColor 60%, transparent);
}
.ProseMirror .formula-error {
  color: rgb(220 38 38);
}
.ProseMirror .formula-field {
  max-width: 100%;
  padding: 0 0.3em;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 0.25rem;
  background-color: color-mix(in srgb, currentColor 5%, transparent);
  color: inherit;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.875em;
  line-height: 1.5;
  outline: none;
}
.ProseMirror .formula-field:focus {
  border-color: var(--p-primary-color);
}
.ProseMirror .formula-block .formula-field {
  display: block;
  width: 100%;
  padding: 0.4em 0.6em;
  resize: none;
  text-align: left;
}
.ProseMirror .formula-preview {
  display: block;
  margin-top: 0.5em;
}
.ProseMirror .formula-preview[hidden] {
  display: none;
}
.ProseMirror .formula:not(.formula-block) .formula-preview {
  position: absolute;
  top: calc(100% + 0.35em);
  left: 0;
  z-index: 10;
  margin: 0;
  padding: 0.3em 0.6em;
  border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
  border-radius: 0.375rem;
  background-color: var(--p-surface-0);
  box-shadow: 0 4px 12px rgb(0 0 0 / 0.12);
  white-space: nowrap;
}
.dark .ProseMirror .formula:not(.formula-block) .formula-preview {
  background-color: var(--color-surface-850);
}
.ProseMirror .formula-preview.formula-error {
  font-size: 0.75em;
  white-space: normal;
}

/* Where a picture is not shown: one not there, or one on the web. */
.ProseMirror .picture-placeholder {
  display: inline-block;
  padding: 0.1em 0.5em;
  border: 1px dashed color-mix(in srgb, currentColor 35%, transparent);
  border-radius: 0.25rem;
  color: color-mix(in srgb, currentColor 60%, transparent);
  font-size: 0.875em;
}

/* The comment gone to last, from the comments list or the caret: drawn over
   its highlight, inside the mark. */
.ProseMirror .comment-current {
  background-color: color-mix(in srgb, var(--color-comment) 30%, transparent);
  border-bottom: 2px solid color-mix(in srgb, var(--color-comment) 30%, transparent);
  border-radius: 0.15em;
}

/* A suggestion: what it puts in underlined in green, what it takes out
   struck through, and a block put in or taken out edged on its left. */
.ProseMirror ins.suggestion {
  color: rgb(21 128 61);
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 0.2em;
}
.ProseMirror del.suggestion {
  color: color-mix(in srgb, currentColor 55%, transparent);
  text-decoration: line-through;
}
/* Words put in straight after words taken out, a hair apart. */
.ProseMirror del.suggestion + ins.suggestion {
  margin-left: 0.15em;
}
.ProseMirror div.suggestion {
  border-left: 2px solid rgb(34 197 94);
  padding-left: 0.75em;
  margin-left: -0.875em;
}
.ProseMirror div.suggestion[data-suggestion='del'] {
  border-left-color: color-mix(in srgb, currentColor 35%, transparent);
  opacity: 0.6;
  text-decoration: line-through;
}
.dark .ProseMirror ins.suggestion {
  color: rgb(74 222 128);
}
/* The suggestion gone to last, as a comment is. */
.ProseMirror .suggestion-current {
  background-color: rgb(34 197 94 / 0.18);
  border-radius: 0.15em;
}
</style>
