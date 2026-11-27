<template>
  <!-- The message's id and its text's elements are what a find looks in. See
       useChatFind. -->
  <div class="group/message relative" :data-message-id="messageId">
    <!-- What is asked of this message rather than of its turn, only when the
         two differ: a turn that is one message has these asked by its own
         buttons (see ChatTurn), and every turn the writer takes is one message however
         it was taken (see useChatCommands). So this only ever floats over
         narration, where a strip reserved above it would cost more room than
         it is worth — never over segments, whose own buttons float in this
         corner. -->
    <div
      v-if="!alone && !isEditing"
      :class="[
        'absolute top-0 right-0 z-10 flex gap-1 rounded-lg bg-surface-0 dark:bg-surface-850 transition-opacity',
        isMobile ? 'opacity-60' : 'opacity-0 group-hover/message:opacity-100',
      ]"
    >
      <!-- Asking again is only offered where it could answer differently. A
           direction is the sentence it was given, so there is nothing to ask. -->
      <Button
        v-if="message?.role === 'assistant'"
        v-tooltip.top="command ? 'Ask again' : 'Regenerate reply'"
        :aria-label="command ? 'Ask again' : 'Regenerate reply'"
        icon="pi pi-refresh"
        text
        rounded
        size="small"
        :disabled="command?.pending === true || (busy && !!command)"
        @click="$emit('regenerate', null)"
      />
      <Button
        v-tooltip.top="showRaw ? 'Show rendered' : 'Show raw'"
        :aria-label="showRaw ? 'Show rendered' : 'Show raw'"
        icon="pi pi-code"
        text
        rounded
        size="small"
        :class="{ '!text-primary-500': showRaw }"
        @click="showRaw = !showRaw"
      />
      <Button
        v-tooltip.top="command ? 'Edit command' : 'Edit message'"
        :aria-label="command ? 'Edit command' : 'Edit message'"
        icon="pi pi-pencil"
        text
        rounded
        size="small"
        :disabled="command?.pending === true || writing"
        @click="startEditing"
      />
      <Button
        v-tooltip.top="'Delete message'"
        aria-label="Delete message"
        icon="pi pi-trash"
        text
        rounded
        size="small"
        severity="danger"
        @click="$emit('delete', null)"
      />
    </div>

    <!-- What a consultation was asked. It is named by its turn, which is the
         whole point of giving it one, so nothing here repeats the name. -->
    <div
      v-if="commandShown && !raw"
      data-command-box
      class="rounded-lg bg-rose-500/10 border border-surface-200 dark:border-surface-700/50 px-3 py-2 flex flex-col gap-1 mb-3"
    >
      <div v-if="detail" class="flex items-center gap-2 text-xs">
        <span class="text-surface-400">{{ detail }}</span>
      </div>
      <div v-if="command.label" class="text-sm text-surface-600 dark:text-surface-300">
        {{ command.label }}
      </div>
      <!-- Only until the first words arrive: a consultation streams into the
           content below, and dots beside prose that is already being written
           say it has not started. -->
      <div
        v-if="command.pending && !message?.content"
        class="px-1 inline-flex items-center gap-2 text-surface-500 self-start"
      >
        <span class="typing-dot"></span>
        <span class="typing-dot"></span>
        <span class="typing-dot"></span>
      </div>
      <p v-if="command.error" class="text-xs text-surface-500 italic m-0">{{ command.error }}</p>
    </div>

    <!-- Context (collapsible, assistant only, kept while the Debug setting is on) -->
    <div
      v-if="contextSummary"
      class="rounded-lg bg-amber-500/15 border border-surface-200 dark:border-surface-700/50 overflow-hidden mb-3"
    >
      <button
        class="w-full text-left text-sm px-3 py-2 flex items-center gap-2 hover:bg-amber-400/10"
        @click="expandContext = !expandContext"
      >
        <i class="pi pi-file text-xs text-amber-700 dark:text-amber-300" />
        <span class="text-sm font-medium text-surface-500">Context sent</span>
        <span class="text-xs text-surface-400 truncate">{{ contextSummary }}</span>
      </button>
      <div
        v-if="expandContext"
        class="px-3 py-2 text-xs border-t-1 border-amber-500/20 flex flex-col gap-2"
      >
        <div v-for="(entry, index) in contextMessages" :key="index" class="flex flex-col gap-1">
          <div class="font-mono font-semibold text-amber-700 dark:text-amber-300">
            {{ entry.role }}
          </div>
          <pre
            v-if="entry.content"
            class="text-surface-600 dark:text-surface-400 whitespace-pre-wrap break-words m-0 pl-3 border-l-2 border-surface-300 dark:border-surface-700"
            >{{ entry.content }}</pre
          >
          <pre
            v-if="entry.calls"
            class="text-surface-500 whitespace-pre-wrap break-words m-0 pl-3 border-l-2 border-surface-300 dark:border-surface-700"
            >{{ entry.calls }}</pre
          >
        </div>
      </div>
    </div>

    <!-- Reasoning (collapsible, assistant only), and the turn's status: one
         line at the top of the message for what the model is doing. Thinking
         while it thinks; what it is waiting on while its tools run or it takes
         in what they returned; how long it thought once it writes. A model
         that does not think has the box only while it waits. -->
    <div
      v-if="hasThinkingBox"
      class="rounded-lg bg-violet-500/20 border border-surface-200 dark:border-surface-700/50 overflow-hidden mb-3"
      data-thinking-box
    >
      <button
        class="w-full text-left text-sm px-3 py-2 flex items-center gap-2"
        :class="canExpand ? 'hover:bg-violet-300/10' : 'cursor-default'"
        :aria-expanded="canExpand ? expandReasoning : undefined"
        @click="canExpand && toggleReasoning()"
      >
        <ChatStatus v-if="showStatus" :activity="activity" :suggesting="wording.suggesting" />
        <span v-else-if="isThinking" class="thinking-text text-sm font-medium">Thinking…</span>
        <span v-else-if="formattedThinkingTime" class="text-sm font-medium text-surface-500"
          >Thought for {{ formattedThinkingTime }}</span
        >
      </button>
      <div
        v-if="canExpand"
        v-show="expandReasoning"
        class="px-3 py-2 text-sm text-surface-600 dark:text-surface-300 prose dark:prose-invert prose-sm max-w-none border-t-1 border-violet-500/20"
        v-html="reasoningHtml"
      />
    </div>

    <!-- What the turn said before it reached for its tools ("Let me look."),
         above them, where it was said. The answer they led to is under them. -->
    <div
      v-if="lead && !isEditing && !raw && !segments.length"
      class="prose dark:prose-invert prose-sm sm:prose max-w-none mb-3"
      data-lead
    >
      <div data-find-text v-html="leadHtml" />
    </div>

    <!-- Each skill the turn consulted, as a block of its own: what it was
         asked, what it thought, the tools it called, what it answered. -->
    <div v-if="consultations.length > 0" class="flex flex-col gap-2 mb-3">
      <ChatConsultation
        v-for="consultation in consultations"
        :key="consultation.id"
        :consultation="consultation"
        :state-key="`${messageId}:consultation:${consultation.id}`"
      />
    </div>

    <!-- What a tool put in front of the writer as it is, which the model was
         told not to repeat: explore's paragraph and listing. -->
    <div v-if="shownResults.length > 0" class="flex flex-col gap-2 mb-3">
      <ChatShown
        v-for="shown in shownResults"
        :key="shown.id"
        :shown="shown"
        :state-key="`${messageId}:shown:${shown.id}`"
      />
    </div>

    <!-- What the model is writing into a tool call, as it writes it. The
         prose of a chapter goes into the call rather than the message, and a
         writer waiting minutes on a spinner does not know it is being written. -->
    <div
      v-for="call in inFlight"
      :key="call.id"
      class="rounded-lg bg-sky-500/15 border border-surface-200 dark:border-surface-700/50 overflow-hidden mb-3"
    >
      <div class="text-sm px-3 py-2 flex items-center gap-2">
        <i class="pi pi-spin pi-spinner text-xs text-sky-600 dark:text-sky-300" />
        <span class="text-sm font-medium text-surface-500">{{ call.verb }}</span>
        <span v-if="call.path" class="text-sm text-surface-600 dark:text-surface-300 truncate">{{
          call.path
        }}</span>
      </div>
      <div
        v-if="call.old || call.prose"
        class="px-3 py-2 text-sm border-t-1 border-sky-500/20 flex flex-col gap-2 max-h-72 overflow-auto"
      >
        <pre
          v-if="call.old"
          class="whitespace-pre-wrap break-words m-0 text-surface-400 line-through"
          >{{ call.old }}</pre
        >
        <pre
          v-if="call.prose"
          class="whitespace-pre-wrap break-words m-0 text-surface-700 dark:text-surface-300"
          >{{ call.prose }}</pre
        >
      </div>
    </div>

    <!-- A server's tool the model wants to call, waiting on the writer: it
         does not say it only reads, so it runs only when they allow it. Or a
         page the model wants to keep in the project, or a tool asking as it
         runs: explore, with how much it would read. -->
    <div
      v-for="approval in approvals"
      :key="approval.id"
      class="rounded-lg bg-amber-500/10 border border-surface-200 dark:border-surface-700/50 overflow-hidden mb-3"
      data-approval
    >
      <div class="text-sm px-3 pt-2 flex items-start gap-2">
        <i class="pi pi-question-circle text-xs text-amber-600 dark:text-amber-300 mt-1" />
        <span
          v-if="approval.save"
          class="text-sm text-surface-600 dark:text-surface-300 min-w-0 break-words"
        >
          Save <span class="font-mono break-all">{{ approval.save.url }}</span> to
          <span class="font-medium">{{ approval.save.folder || 'the project' }}</span
          ><template v-if="approval.save.title">
            as <span class="font-medium">{{ approval.save.title }}</span></template
          >
        </span>
        <span
          v-else-if="approval.read"
          class="text-sm text-surface-600 dark:text-surface-300 min-w-0 break-words"
        >
          Read <span class="font-mono break-all">{{ approval.read }}</span>
        </span>
        <span
          v-else-if="approval.question"
          class="text-sm text-surface-600 dark:text-surface-300 min-w-0 break-words"
          data-question
          >{{ approval.question }}</span
        >
        <span v-else class="text-sm text-surface-600 dark:text-surface-300 min-w-0">
          <span class="font-medium">{{ approval.server }}</span> wants to run
          <span class="font-mono">{{ approval.tool }}</span>
        </span>
      </div>
      <div class="px-3 pb-2 pt-1 flex flex-wrap justify-end gap-2">
        <Button
          label="Deny"
          size="small"
          text
          severity="secondary"
          data-action="deny"
          @click="answerApproval(approval.id, 'deny')"
        />
        <!-- The site, where the address is what asks; else every page from
             now on, or what the tool asking says it means. -->
        <Button
          v-if="approval.save || approval.read || approval.question"
          :label="approval.site ? `Always allow ${approval.site}` : 'Always allow'"
          size="small"
          text
          data-action="always"
          @click="answerApproval(approval.id, 'always')"
        />
        <!-- The tool, or the whole server: a server whose every tool asks,
             one at a time, interrupts every turn. -->
        <Button
          v-else
          label="Always allow"
          icon="pi pi-angle-down"
          icon-pos="right"
          size="small"
          text
          aria-haspopup="true"
          aria-controls="always_allow_menu"
          data-action="always"
          @click="openAlwaysAllow($event, approval)"
        />
        <Button
          label="Allow"
          size="small"
          severity="success"
          data-action="allow"
          @click="answerApproval(approval.id, 'allow')"
        />
      </div>
      <pre
        v-if="approval.args"
        class="px-3 py-2 text-xs border-t-1 border-amber-500/20 whitespace-pre-wrap break-words m-0 text-surface-600 dark:text-surface-400 max-h-48 overflow-auto"
        >{{ approval.args }}</pre
      >
    </div>

    <Menu
      id="always_allow_menu"
      ref="alwaysAllowMenu"
      :model="alwaysAllowChoices"
      :popup="true"
      data-always-allow-menu
    />

    <!-- What the assistant proposed, waiting on the writer or decided. The
         change is shown the way it was shown arriving; the buttons are what
         asking first was for. -->
    <div
      v-for="proposal in proposals"
      :key="`proposal_${proposal.index}`"
      class="rounded-lg bg-amber-500/10 border border-surface-200 dark:border-surface-700/50 overflow-hidden mb-3"
    >
      <div class="text-sm px-3 py-2 flex items-center gap-2">
        <i class="pi pi-pencil text-xs text-amber-600 dark:text-amber-300" />
        <span class="text-sm font-medium text-surface-500">{{ proposal.verb }}</span>
        <span class="text-sm text-surface-600 dark:text-surface-300 truncate flex-1">{{
          proposal.path
        }}</span>
        <template v-if="proposal.status === 'proposed'">
          <Button
            label="Reject"
            size="small"
            text
            severity="secondary"
            @click="$emit('reject', proposal.index)"
          />
          <Button
            label="Accept"
            size="small"
            severity="success"
            @click="$emit('accept', proposal.index)"
          />
        </template>
        <span v-else class="text-xs text-surface-400 capitalize">{{ proposal.status }}</span>
      </div>
      <div
        v-if="proposal.old || proposal.prose"
        class="px-3 py-2 text-sm border-t-1 border-amber-500/20 flex flex-col gap-2 max-h-72 overflow-auto"
      >
        <pre
          v-if="proposal.old"
          class="whitespace-pre-wrap break-words m-0 text-surface-400 line-through"
          >{{ proposal.old }}</pre
        >
        <pre
          v-if="proposal.prose"
          class="whitespace-pre-wrap break-words m-0 text-surface-700 dark:text-surface-300"
          >{{ proposal.prose }}</pre
        >
      </div>
    </div>

    <!-- Tool calls (collapsible, assistant only) -->
    <div
      v-if="toolCalls.length > 0"
      class="rounded-lg bg-sky-500/15 border border-surface-200 dark:border-surface-700/50 overflow-hidden mb-3"
    >
      <button
        class="w-full text-left text-sm px-3 py-2 flex items-center gap-2 hover:bg-sky-400/10"
        @click="expandToolCalls = !expandToolCalls"
      >
        <!-- One line, however many tools: the names give way first. -->
        <i class="pi pi-wrench flex-none text-xs text-sky-600 dark:text-sky-300" />
        <span class="flex-none whitespace-nowrap text-sm font-medium text-surface-500"
          >{{ toolCalls.length }} tool call{{ toolCalls.length === 1 ? '' : 's' }}</span
        >
        <template v-if="failedCalls">
          <i
            class="pi pi-exclamation-circle flex-none text-xs text-red-600 dark:text-red-400"
            aria-hidden="true"
            data-failed-calls
          />
          <span class="sr-only">{{ failedCalls }} failed</span>
        </template>
        <span class="min-w-0 text-xs text-surface-400 truncate">{{ toolCallSummary }}</span>
      </button>
      <div
        v-show="expandToolCalls"
        class="px-3 py-2 text-xs text-surface-600 dark:text-surface-300 border-t-1 border-sky-500/20 flex flex-col gap-2"
      >
        <div
          v-for="tc in toolCalls"
          :key="tc.id"
          class="flex flex-col gap-1"
          :data-failed="tc.failed || undefined"
        >
          <div class="font-mono">
            <i
              v-if="tc.failed"
              class="pi pi-exclamation-circle text-xs mr-1 text-red-600 dark:text-red-400"
              aria-hidden="true"
            />
            <span
              class="font-semibold"
              :class="
                tc.failed ? 'text-red-700 dark:text-red-400' : 'text-sky-700 dark:text-sky-300'
              "
              >{{ tc.name }}</span
            >
            <span v-if="tc.code === null" class="text-surface-500"
              >({{ formatToolArguments(tc.arguments) }})</span
            >
          </div>
          <!-- Python's code as code, not as the JSON the model sent it in. -->
          <pre
            v-if="tc.code !== null"
            class="text-surface-700 dark:text-surface-200 whitespace-pre overflow-x-auto m-0 pl-3 border-l-2 border-sky-500/40"
            data-python-code
            >{{ tc.code }}</pre
          >
          <!-- The document the call made or changed, to go and read it. -->
          <div v-if="tc.wrote" class="pl-3">
            <button
              type="button"
              class="underline text-left break-all text-sky-700 dark:text-sky-300"
              data-action="open-written"
              @click="documents().open(tc.wrote.id)"
            >
              {{ tc.wrote.path }}
            </button>
          </div>
          <div
            v-if="tc.result === null"
            class="text-surface-500 italic pl-3 border-l-2 border-surface-300 dark:border-surface-700"
          >
            running…
          </div>
          <!-- Python's output as it was printed: a table's columns stay in
               line, and a long line scrolls rather than wraps. -->
          <pre
            v-else
            class="text-surface-600 dark:text-surface-400 m-0 pl-3 border-l-2"
            :class="[
              tc.failed ? 'border-red-500/60' : 'border-surface-300 dark:border-surface-700',
              tc.python ? 'whitespace-pre overflow-x-auto' : 'whitespace-pre-wrap break-words',
            ]"
            :data-python-output="tc.python || undefined"
            >{{ tc.resultDisplay }}</pre
          >
          <!-- A server's answer is the model's for this turn only; this keeps
               it in the project. See mcp/saved.js. -->
          <div v-if="tc.savable" class="pl-3 flex items-center gap-2" data-saved-result>
            <template v-if="savedResults[tc.id]">
              <span class="text-surface-500">Saved as {{ savedPath(tc.id) }}</span>
              <button
                type="button"
                class="underline text-sky-700 dark:text-sky-300"
                data-action="open-saved"
                @click="documents().open(savedResults[tc.id])"
              >
                Open
              </button>
            </template>
            <Button
              v-else
              label="Save to project"
              icon="pi pi-file-plus"
              size="small"
              text
              data-action="save-to-project"
              @click="saving = tc"
            />
          </div>
        </div>
      </div>
    </div>

    <SaveToolResultDialog
      v-if="saving"
      :visible="Boolean(saving)"
      :story-id="storyId"
      :server="saving.server"
      :tool="saving.tool"
      :args="saving.arguments"
      :result="saving.result"
      @update:visible="open => !open && (saving = null)"
      @saved="document => markSaved(document)"
    />

    <!-- Edit mode. A command is edited as the line that would ask it, because
         that is the thing the writer wrote; what is stored is the answer it
         got. See formatCommand. -->
    <div v-if="isEditing" class="mb-2 flex flex-col gap-2">
      <MessageEditField
        ref="editTextarea"
        v-model="editContent"
        :story-id="storyId"
        :attach="message?.role === 'user'"
        rows="4"
        class="w-full"
        :placeholder="command ? 'Edit command…' : 'Edit message…'"
        @keydown="handleEditKeydown"
      />
      <div class="flex items-center gap-2">
        <span class="flex-1" />
        <Button
          v-tooltip.top="'Cancel'"
          aria-label="Cancel"
          icon="pi pi-times"
          text
          rounded
          size="small"
          @click="cancelEdit"
        />
        <Button
          v-tooltip.top="'Save'"
          aria-label="Save"
          icon="pi pi-check"
          text
          rounded
          size="small"
          severity="success"
          @click="saveEdit"
        />
      </div>
    </div>

    <!-- What the model is sent: the whole turn, tags and all. Nothing else in
         here shows that, because nothing else in here is written for it. -->
    <div
      v-else-if="raw"
      class="bg-surface-50 dark:bg-surface-800 rounded-lg p-4 overflow-x-auto border border-surface-200 dark:border-surface-700"
    >
      <pre
        class="text-sm text-surface-700 dark:text-surface-300 whitespace-pre-wrap break-words m-0"
        data-find-text
        >{{ message?.content }}</pre
      >
    </div>

    <!-- A turn the writer took, in the pieces they took it in. -->
    <div v-else-if="segments.length" class="flex flex-col gap-2">
      <ChatSegment
        v-for="(segment, index) in segments"
        :key="index"
        :segment="segment"
        :story-id="storyId"
        :state-key="`${messageId}:${index}`"
        :alone="alone && segments.length === 1"
        :busy="busy"
        @regenerate="$emit('regenerate', index)"
        @delete="$emit('delete', index)"
        @revise="(text, done) => $emit('revise', index, text, done)"
      />
    </div>

    <!-- Content. A consultation has already shown what it was asked, and
         what the turn said before its tools is above them. -->
    <div v-else-if="answer" class="prose dark:prose-invert prose-sm sm:prose max-w-none">
      <div data-find-text v-html="contentHtml" />
    </div>

    <!-- Empty state for new messages, while a turn is writing into them. Not
         for a command: its own block is already saying it is waiting. Not
         under the thinking box either, which says what the turn is doing:
         dots that came back with every thought and went with every call made
         the turn jump. -->
    <div
      v-else-if="activity && message && !message.content && !command && !hasThinkingBox"
      class="px-2 inline-flex items-center gap-2 text-surface-500"
    >
      <span class="typing-dot"></span>
      <span class="typing-dot"></span>
      <span class="typing-dot"></span>
    </div>

    <!-- Why the turn failed, under whatever it wrote first. Its buttons go
         under the words where the two don't fit side by side. -->
    <div
      v-if="failure && !isEditing"
      class="flex flex-wrap items-start gap-x-2 gap-y-1 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm"
      :class="{ 'mt-3': message?.content }"
      data-answer-error
    >
      <i
        class="pi pi-exclamation-circle mt-0.5 flex-none text-red-600 dark:text-red-400"
        aria-hidden="true"
      />
      <p class="m-0 flex-1 min-w-[12rem] break-words text-surface-700 dark:text-surface-200">
        <span class="font-medium">{{
          message?.content ? 'The reply was cut off.' : 'No reply came.'
        }}</span>
        {{ failure }}
      </p>
      <div class="flex flex-none ml-auto">
        <Button
          v-if="fix"
          :label="FIX_LABELS[fix.kind]"
          size="small"
          text
          class="flex-none !py-0.5"
          :data-action="`fix-${fix.kind}`"
          @click="$emit('fix', fix)"
        />
        <Button
          label="Retry"
          icon="pi pi-refresh"
          size="small"
          text
          class="flex-none !py-0.5"
          @click="$emit('regenerate', null)"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, nextTick, toRaw, watch } from 'vue'
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import ChatSegment from './ChatSegment.vue'
import MessageEditField from './MessageEditField.vue'
import ChatStatus from './ChatStatus.vue'
import ChatConsultation from './ChatConsultation.vue'
import ChatShown from './ChatShown.vue'
import { useChats } from '@/composables/useChats'
import { useScreenSize } from '@/composables/useScreenSize'
import { holdTurnWhile, useTurnState } from '@/composables/useNearTurns.js'
import { renderMarkdown } from '@/utils/markdown'
import { commandDetail, formatAnswered, formatTurn } from '@/ai/commands.js'
import { describeProgress, describeEdit, writesProse } from '@/ai/tools/progress.js'
import {
  formatPythonResult,
  formatThinkingTime,
  formatToolArguments,
  formatToolResult,
} from '@/utils/formatters'
import { consultationsIn, fromDirectorNote, isConsultation } from '@/ai/skills/consultations.js'
import { useToolApprovals } from '@/composables/useToolApprovals.js'
import { serverTool } from '@/mcp/servers.js'
import { canSave } from '@/mcp/saved.js'
import { READ_WEB_PAGE, SAVE_WEB_PAGE } from '@/ai/tools/web.js'
import { RUN_PYTHON } from '@/ai/tools/python.js'
import { useDocuments } from '@/composables/useDocuments.js'
import SaveToolResultDialog from './SaveToolResultDialog.vue'
import { useApplicationState } from '@/composables/useApplicationState'

const props = defineProps({
  messageId: { type: String, required: true },
  storyId: { type: String, required: true },
  showReasoning: { type: Boolean, default: true },
  // Whether this message is its whole turn, in which case the turn's buttons
  // ask its questions for it and it shows none of its own.
  alone: { type: Boolean, default: false },
  // Shown as the model is sent it, when the turn's menu asked for that.
  raw: { type: Boolean, default: false },
  // What the turn being generated into this message is doing right now, or
  // null when none is. Live, not stored: see TurnActivity in useAIChat.js.
  /** @type {import('vue').PropType<import('@/composables/useAIChat.js').TurnActivity|null>} */
  activity: { type: Object, default: null },
  // Whether an answer is being written anywhere in the chat, which no command
  // can be asked again under.
  busy: { type: Boolean, default: false },
  // Whether it is being written into this message, which can't be edited under it.
  writing: { type: Boolean, default: false },
})

const emit = defineEmits(['regenerate', 'delete', 'revise', 'accept', 'reject', 'fix'])

// Get chat API
const chatsApi = useChats(props.storyId)
const { isMobile } = useScreenSize()

// Get message data
/** @type {import('vue').ComputedRef<import('@/types/models.js').Message|null>} */
const message = chatsApi.getMessageById(props.messageId)

const { applyEditsFor } = useApplicationState()
/** Whether the chat suggests its edits to the text, for how its calls read. */
const wording = computed(() => ({
  suggesting:
    applyEditsFor(message.value ? chatsApi.getChatById(message.value.chatId) : null) === 'ask',
}))

// Edit mode state. The turn stays in the page while it is open, so scrolling
// away does not lose what was typed. See useNearTurns.
const isEditing = ref(false)
const editContent = ref('')
const editTextarea = ref(/** @type {{ focus: () => void }|null} */ (null))
holdTurnWhile(isEditing)

// What the writer has opened in the message is kept by the chat rather than by
// this component, which goes when the turn is scrolled far enough away.

/** Whether to show the message as the model is sent it: the turn's word when it is the turn, else its own. */
const showRaw = useTurnState(`${props.messageId}:raw`, false)
const raw = computed(() => (props.alone ? props.raw : showRaw.value))

const startEditing = async () => {
  if (isEditing.value) return
  // The whole turn as the writer would have typed it: every piece, with the
  // answers written under the ones that got any. See formatTurn.
  editContent.value = segments.value.length
    ? formatTurn(segments.value)
    : command.value
      ? formatAnswered(command.value)
      : message.value?.content || ''
  isEditing.value = true
  await nextTick()
  editTextarea.value?.focus()
}

const saveEdit = () => {
  // A command goes back through the composable that owns them: it decides
  // whether the edit is asking again or only rewording the question, and it can
  // refuse a line that is no longer a command at all. The editor stays open
  // until it says otherwise, so a refused edit does not lose what was typed.
  if (command.value || segments.value.length) {
    emit('revise', null, editContent.value, error => {
      if (!error) {
        isEditing.value = false
        editContent.value = ''
      }
    })
    return
  }

  if (message.value && editContent.value !== message.value.content) {
    chatsApi.updateMessage(message.value.id, {
      content: editContent.value,
      edited: true,
      editedAt: Date.now(),
      updated: Date.now(),
    })
  }
  isEditing.value = false
}

const cancelEdit = () => {
  isEditing.value = false
  editContent.value = ''
}

// A turn that starts writing into the message replaces what the editor holds:
// asked again from the turn's button, or by sending the turn before it again.
watch(
  () => Boolean(props.activity),
  writing => writing && cancelEdit()
)

// Opening the editor is this message's own business, and the one thing the
// turn's buttons reach into it for.
defineExpose({ startEditing })

/**
 * Handle keyboard shortcuts in edit mode
 * @param {KeyboardEvent} event
 */
const handleEditKeydown = event => {
  // Cmd+Enter (Mac) or Ctrl+Enter (Windows/Linux) to save
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    saveEdit()
  }
  // Escape to cancel
  else if (event.key === 'Escape') {
    event.preventDefault()
    cancelEdit()
  }
}

const contentHtml = computed(() => (answer.value ? renderMarkdown(answer.value) : ''))

const leadHtml = computed(() => (lead.value ? renderMarkdown(lead.value) : ''))

const reasoningHtml = computed(() => {
  if (!message.value?.reasoningContent) return ''
  return renderMarkdown(message.value.reasoningContent)
})

// Saved context display. Only present when the Debug setting was on for this
// turn; every other message shows nothing here.
const expandContext = useTurnState(`${props.messageId}:context`, false)

/**
 * The request that opened this turn, flattened for display.
 *
 * Tool calls are rendered beside the content they came with rather than
 * dropped: an assistant entry replayed from an earlier turn often has no text
 * at all, and an empty block says nothing about what the model actually sent.
 *
 * @type {import('vue').ComputedRef<Array<{role: string, content: string, calls: string}>>}
 */
const contextMessages = computed(() => {
  const context = message.value?.metadata?.context
  if (!Array.isArray(context)) return []

  return context.map(entry => ({
    role: entry.tool_call_id ? `${entry.role} (${entry.tool_call_id})` : entry.role,
    content: typeof entry.content === 'string' ? entry.content : '',
    calls: entry.tool_calls ? JSON.stringify(entry.tool_calls, null, 2) : '',
  }))
})

/**
 * How much was sent, so the panel is worth opening or it isn't.
 *
 * Counted off the raw request rather than `contextMessages`: a long chat keeps
 * hundreds of these, each hundreds of entries long, and going through the
 * reactive copy would put a proxy and a dependency on every entry of every one
 * of them for a line of text that never changes.
 */
const contextSummary = computed(() => {
  const context = toRaw(message.value?.metadata?.context)
  if (!Array.isArray(context) || context.length === 0) return ''
  const characters = context.reduce(
    (total, entry) =>
      total +
      (typeof entry.content === 'string' ? entry.content.length : 0) +
      (entry.tool_calls ? JSON.stringify(entry.tool_calls, null, 2).length : 0),
    0
  )
  const count = context.length
  return `${count} message${count === 1 ? '' : 's'} · ${characters.toLocaleString()} characters`
})

/**
 * The tool the writer ran, when this message is the record of one rather than
 * something they typed. Absent on every ordinary message, and the whole block
 * with it.
 *
 * @type {import('vue').ComputedRef<import('@/types/models.js').ChatCommand|undefined>}
 */
const command = computed(() => message.value?.metadata?.command)

/**
 * What the turn was made of, when the writer took it in pieces.
 *
 * Empty on a message somebody else spoke: a consultation is one speaker saying
 * one thing, and carries its record in `metadata.command` instead.
 *
 * @type {import('vue').ComputedRef<import('@/types/models.js').MessageSegment[]>}
 */
const segments = computed(() => message.value?.segments || [])

/**
 * The working beside a consultation's answer: how much of the conversation a
 * compaction was told to keep. Never sent — the model is reading the record.
 */
const detail = computed(() => (command.value ? commandDetail(command.value) : ''))

/**
 * Whether the command has anything to show above its answer. One asked with
 * nothing to add — a summary with no instructions, from Summarize up to
 * here — has nothing, and an empty box would say something was left out.
 */
const commandShown = computed(() => {
  const asked = command.value
  if (!asked) return false
  return Boolean(
    detail.value || asked.label || asked.error || (asked.pending && !message.value?.content)
  )
})

/**
 * Every skill the turn consulted, answered or still running. A turn from when
 * a chat could run the Director ahead of the assistant kept a note of it
 * instead, and that note is the first block.
 */
const consultations = computed(() => {
  const note = message.value?.metadata?.director
  return [
    ...(note ? [fromDirectorNote(note)] : []),
    ...consultationsIn(message.value?.metadata?.apiTrajectory, message.value?.pendingToolCalls),
  ]
})

/**
 * What the turn's tools put in front of the writer as it is, in the order
 * they answered. See `ToolContext.show`.
 */
const shownResults = computed(() => {
  const trajectory = message.value?.metadata?.apiTrajectory
  if (!Array.isArray(trajectory)) return []
  return trajectory
    .filter(item => item?.role === 'tool' && item._shown)
    .map(item => ({ id: item.tool_call_id || '', ...item._shown }))
})

// Reasoning expansion state
const expandReasoning = useTurnState(`${props.messageId}:reasoning`, false)
const toggleReasoning = () => {
  expandReasoning.value = !expandReasoning.value
}

// Tool call display
const expandToolCalls = useTurnState(`${props.messageId}:tools`, false)

/**
 * Flatten an assistant message's apiTrajectory into a display-ready list of
 * tool calls, each paired with its result content (if available). A call to a
 * skill is a consultation, with a block of its own, and not listed here.
 *
 * @typedef {Object} ToolCallDisplay
 * @property {string} id
 * @property {string} name
 * @property {any} arguments  - Parsed JSON object, or raw string if parse failed
 * @property {string|null} result  - Raw JSON content from tool result, or null if still running
 * @property {string} resultDisplay  - Truncated, prettified version of `result` for display
 * @property {string} server - For a server's tool, the server, as the writer named it
 * @property {string} tool - For a server's tool, the tool, as its server names it
 * @property {boolean} savable - A server's answer, or a web page read, that can be kept in the project
 * @property {boolean} failed - It came back with an error rather than an answer
 * @property {{id: string, path: string}|null} wrote - The document it made or changed, there still
 * @property {string|null} code - For a run of Python, its code
 * @property {boolean} python - It is a run of Python, whose output is shown as printed
 */
const toolCalls = computed(() => {
  /** @type {ToolCallDisplay[]} */
  const out = []
  const trajectory = message.value?.metadata?.apiTrajectory
  if (!Array.isArray(trajectory) || trajectory.length === 0) return out

  const written = writtenDocuments()

  const resultsById = new Map()
  for (const item of trajectory) {
    if (item.role === 'tool' && item.tool_call_id) {
      resultsById.set(item.tool_call_id, item)
    }
  }

  for (const item of trajectory) {
    if (item.role !== 'assistant' || !Array.isArray(item.tool_calls)) continue
    for (const tc of item.tool_calls) {
      if (isConsultation(tc.function?.name || '', resultsById.get(tc.id))) continue
      const rawArgs = tc.function?.arguments ?? ''
      let parsedArgs = rawArgs
      try {
        parsedArgs = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs
      } catch {
        // Keep raw string if not valid JSON
      }
      const result = resultsById.has(tc.id) ? resultsById.get(tc.id).content : null
      const name = tc.function?.name || 'unknown'
      // A server's tool, by the server still connected, or by its name's
      // prefix for one that has gone since. A web page is kept too.
      const found = serverTool(name)
      const prefixed = name.includes('__') ? name.split('__') : null
      const page = name === READ_WEB_PAGE
      // A run of a script of the project's says which, as any call says its
      // arguments; a run of code shows the code.
      const python = name === RUN_PYTHON
      const code = python && typeof parsedArgs?.code === 'string' ? parsedArgs.code : null
      out.push({
        id: tc.id,
        name,
        arguments: parsedArgs,
        result,
        resultDisplay:
          result === null ? '' : python ? formatPythonResult(result) : formatToolResult(result),
        server: found?.server.name || prefixed?.[0] || (page ? 'Web' : ''),
        tool: found?.tool.title || found?.tool.name || prefixed?.slice(1).join('__') || name,
        savable: Boolean(found || prefixed || page) && canSave(result),
        failed: failedResult(result),
        wrote: written(name, parsedArgs),
        code,
        python,
      })
    }
  }
  return out
})

/** The project's documents, reached only once a result has been saved. */
const documents = () => useDocuments(props.storyId)

/**
 * Whether a call came back with an error rather than an answer. Every way a
 * call fails — the tool threw, refused, ran out of time, was not offered —
 * answers the model with an object holding `error`.
 *
 * @param {string|null} result
 * @returns {boolean}
 */
const failedResult = result => {
  if (!result) return false
  try {
    const parsed = JSON.parse(result)
    return Boolean(parsed) && typeof parsed === 'object' && typeof parsed.error === 'string'
  } catch {
    return false
  }
}

/** @param {unknown} path */
const pathKey = path =>
  typeof path === 'string'
    ? path
        .trim()
        .replace(/^\/+|\/+$/g, '')
        .toLowerCase()
    : ''

/**
 * What the turn's calls wrote, to find each call's document by: its record of
 * the changes it made names the document, the tool and where it was.
 *
 * @returns {(name: string, args: any) => {id: string, path: string}|null}
 */
const writtenDocuments = () => {
  const edits = message.value?.metadata?.documentEdits
  if (!Array.isArray(edits) || edits.length === 0) return () => null

  const byCall = new Map(
    edits
      .filter(
        edit =>
          edit.documentId &&
          edit.tool !== 'create_folder' &&
          edit.status !== 'proposed' &&
          edit.status !== 'rejected'
      )
      .map(edit => [`${edit.tool}\n${pathKey(edit.path)}`, edit])
  )
  return (name, args) => {
    const edit = byCall.get(`${name}\n${pathKey(args?.path)}`)
    if (!edit) return null
    const shelf = documents()
    if (!shelf.get(edit.documentId)) return null
    return { id: edit.documentId, path: shelf.pathOf(edit.documentId) || edit.path }
  }
}

/**
 * How many of the turn's calls failed, for its block to say before it is
 * opened, once the turn is over. A call the model made again and got done
 * after (the same tool, on the same document) failed only on the way and is
 * not counted, though it is still marked inside the block.
 */
const failedCalls = computed(() => {
  if (props.activity) return 0
  const calls = toolCalls.value
  const retried = (tc, i) =>
    calls
      .slice(i + 1)
      .some(
        later =>
          later.name === tc.name &&
          later.result !== null &&
          !later.failed &&
          pathKey(later.arguments?.path) === pathKey(tc.arguments?.path)
      )
  return calls.filter((tc, i) => tc.failed && !retried(tc, i)).length
})

/**
 * The turn's words split where its tools come: what it said before reaching
 * for them, and the answer they led to.
 *
 * Each round's words before its calls are on the record of the round, and the
 * message holds every round's words in order, so the ones before the calls are
 * where the message begins. A message the writer has edited since, or one
 * that does not begin with them, is shown whole under the tools as before.
 */
const split = computed(() => {
  const content = message.value?.content || ''
  const trajectory = message.value?.metadata?.apiTrajectory
  if (!content || !Array.isArray(trajectory) || toolCalls.value.length === 0) {
    return { lead: '', answer: content }
  }

  let end = 0
  for (const item of trajectory) {
    if (item.role !== 'assistant' || !item.tool_calls?.length) continue
    const said = typeof item.content === 'string' ? item.content.trim() : ''
    if (!said) continue
    const at = content.indexOf(said, end)
    // Words moved off the reply, as a skill's loading is, are not in it.
    if (at === -1) continue
    if (content.slice(end, at).trim()) break
    end = at + said.length
  }
  return { lead: content.slice(0, end).trim(), answer: content.slice(end).trim() }
})

const lead = computed(() => split.value.lead)
const answer = computed(() => split.value.answer)

/** The tool call whose result is being saved, while the dialog is open. */
const saving = ref(/** @type {ToolCallDisplay|null} */ (null))

/** Results saved from this turn, by call: the document each became. */
const savedResults = useTurnState(
  `${props.messageId}:saved-results`,
  /** @type {Record<string, string>} */ ({})
)

/** @param {{id: string}} document */
const markSaved = document => {
  if (!saving.value) return
  savedResults.value = { ...savedResults.value, [saving.value.id]: document.id }
}

/** @param {string} callId */
const savedPath = callId => documents().pathOf(savedResults.value[callId]) || 'a document'

/**
 * The calls still in flight, described from however much of them has come.
 * One the trajectory already has a result for is done, whatever the message
 * still says.
 */
const inFlight = computed(() => {
  const pending = message.value?.pendingToolCalls
  if (!Array.isArray(pending) || pending.length === 0) return []
  const done = new Set(toolCalls.value.filter(tc => tc.result !== null).map(tc => tc.id))
  // Only the calls with prose to watch grow. The rest are said in the status
  // line, which stays one line high: a box that came and went with every
  // search made the turn jump on every round.
  return pending
    .filter(call => !done.has(call.id) && writesProse(call.name))
    .map((call, index) => ({
      id: call.id || `pending_${index}`,
      ...describeProgress(call.name, call.arguments, wording.value),
    }))
})

const { pending: pendingApprovals, answer: answerApproval } = useToolApprovals(
  () => props.messageId
)

/** The call whose Always allow is open, and the choice it offers. */
const alwaysAllowMenu = ref(/** @type {any} */ (null))
const alwaysAllowFor = ref(/** @type {{id: string, server: string, tool: string}|null} */ (null))

const alwaysAllowChoices = computed(() => {
  const approval = alwaysAllowFor.value
  if (!approval) return []
  return [
    { label: 'This tool', command: () => answerApproval(approval.id, 'always') },
    {
      label: `Everything from ${approval.server}`,
      command: () => answerApproval(approval.id, 'always-server'),
    },
  ]
})

/**
 * @param {Event} event
 * @param {{id: string, server: string, tool: string}} approval
 */
const openAlwaysAllow = (event, approval) => {
  alwaysAllowFor.value = approval
  alwaysAllowMenu.value?.toggle(event)
}

/**
 * What a page the model asks to keep is, for asking: its address, the folder
 * it goes in, and what it is to be called, as the model asked.
 *
 * @param {string} written - The call's arguments, as the model wrote them
 * @returns {{url: string, folder: string, title: string}}
 */
const saveAsked = written => {
  let asked = {}
  try {
    asked = JSON.parse(written || '{}') || {}
  } catch {
    // Not JSON: the call will say so when it runs.
  }
  const text = (/** @type {unknown} */ value) => (typeof value === 'string' ? value.trim() : '')
  return {
    url: text(asked.url),
    folder: text(asked.folder).replace(/^\/+|\/+$/g, ''),
    title: text(asked.title),
  }
}

/**
 * An address for the writer to read: with what was encoded in it spelled
 * out, so words written into it show as words.
 *
 * @param {string} address
 * @returns {string}
 */
const asWritten = address => {
  try {
    return decodeURIComponent(address)
  } catch {
    return address
  }
}

/**
 * The calls this turn is waiting on the writer to allow, named the way they
 * were named when the server was added: the server, and the tool's own name.
 * A page to keep is said by its address and where it goes.
 */
const approvals = computed(() =>
  pendingApprovals.value.map(approval => {
    // What a tool asks as it runs is the question, whichever tool asks it: a
    // page that turned out to be on the writer's own network, not the read.
    if (approval.question) {
      return {
        id: approval.id,
        question: approval.question,
        site: approval.site,
        server: '',
        tool: '',
        args: '',
      }
    }
    if (approval.name === SAVE_WEB_PAGE) {
      const save = saveAsked(approval.arguments)
      return {
        id: approval.id,
        save: { ...save, url: asWritten(save.url) },
        site: approval.site,
        server: '',
        tool: '',
        args: '',
      }
    }
    if (approval.name === READ_WEB_PAGE) {
      return {
        id: approval.id,
        read: asWritten(saveAsked(approval.arguments).url),
        site: approval.site,
        server: '',
        tool: '',
        args: '',
      }
    }
    const found = serverTool(approval.name)
    let args = approval.arguments
    try {
      args = JSON.stringify(JSON.parse(approval.arguments || '{}'), null, 2)
    } catch {
      // Shown as the model wrote it
    }
    return {
      id: approval.id,
      server: found?.server.name || 'A server',
      tool: found?.tool.title || found?.tool.name || approval.name,
      args: args === '{}' ? '' : args,
    }
  })
)

/**
 * The changes this turn put to the writer, decided or not, in the order the
 * turn made them. A change that went straight in is the tool panel's to show.
 */
const proposals = computed(() => {
  const edits = message.value?.metadata?.documentEdits
  if (!Array.isArray(edits)) return []
  return edits
    .map((edit, index) => ({ index, status: edit.status, ...describeEdit(edit) }))
    .filter(proposal => proposal.status)
})

const toolCallSummary = computed(() => {
  if (toolCalls.value.length === 0) return ''
  const names = toolCalls.value.map(tc => tc.name)
  const unique = Array.from(new Set(names))
  return unique.slice(0, 3).join(', ') + (unique.length > 3 ? '…' : '')
})

// Thinking right now. The turn says so when it is streaming thought, in
// whichever round: a model thinks again after every tool result, long after
// its first thought ended. A consultation has no live turn, and is thinking
// until it first stops.
const isThinking = computed(() => {
  if (props.activity?.phase === 'thinking') return true
  return Boolean(
    message.value?.reasoningContent &&
      message.value?.streamingStartTime &&
      !message.value?.thinkingFinishTime
  )
})

// A call being written, a tool running, or a request out with nothing back
// yet: the stretches the status line speaks for.
const showStatus = computed(() =>
  ['calling', 'running', 'waiting'].includes(props.activity?.phase ?? '')
)

// Whether the box has thinking to open onto, rather than only a status.
const canExpand = computed(() => props.showReasoning && hasReasoning.value)

// Why the turn failed, once it is over. See MessageMetadata.error.
const failure = computed(() => (props.activity ? '' : message.value?.metadata?.error || ''))

/** What fixes it, offered beside Retry. See MessageMetadata.errorFix. */
const fix = computed(() => (failure.value ? (message.value?.metadata?.errorFix ?? null) : null))

const FIX_LABELS = Object.freeze({
  connection: 'Connection settings',
  credits: 'Add credits',
  model: 'Choose a model',
})

// The box at the top: thinking to open, or a status to say.
const hasThinkingBox = computed(() => canExpand.value || isThinking.value || showStatus.value)

// Check if we have reasoning content to display
// Not the assistant's alone any more: a command that consults a model has
// thinking of its own, and it is the same thinking this block was built for.
const hasReasoning = computed(() => Boolean(message.value?.reasoningContent))

// Every stretch the turn thought for, added up; a turn from before that was
// kept thought from its start until its thinking first stopped.
const formattedThinkingTime = computed(() => {
  if (message.value?.thinkingTime) return formatThinkingTime(message.value.thinkingTime)
  if (!message.value?.thinkingFinishTime || !message.value?.streamingStartTime) return ''
  const thinkingDuration = message.value.thinkingFinishTime - message.value.streamingStartTime
  return formatThinkingTime(thinkingDuration)
})
</script>

<style scoped>
.typing-dot {
  width: 4px;
  height: 4px;
  border-radius: 9999px;
  background: color-mix(in oklab, currentColor 70%, transparent);
  display: inline-block;
  animation: td 1.2s infinite ease-in-out;
}
.typing-dot:nth-child(2) {
  animation-delay: 0.15s;
}
.typing-dot:nth-child(3) {
  animation-delay: 0.3s;
}

.thinking-text {
  animation: pulse 1.5s infinite ease-in-out;
}

/* A table or a link with no spaces in it can be wider than the chat on a
   phone. The table scrolls on its own and the link breaks, rather than the
   whole chat scrolling sideways. */
.prose {
  overflow-wrap: break-word;
}

.prose :deep(table) {
  display: block;
  overflow-x: auto;
}

/* The markdown sits in a wrapper, so the prose rules that take the space off
   its first and last blocks miss it: a reply that opens with a heading started
   a heading's margin below its header, and every reply ended a paragraph's
   margin above its turn's buttons. */
.prose :deep([data-find-text] > :first-child) {
  margin-top: 0;
}

.prose :deep([data-find-text] > :last-child) {
  margin-bottom: 0;
}

/* Enable line wrapping in code blocks */
.prose :deep(pre) {
  overflow-x: auto;
  white-space: pre-wrap;
  word-wrap: break-word;
}

.prose :deep(pre code) {
  white-space: pre-wrap;
  word-wrap: break-word;
}

@keyframes td {
  0%,
  60%,
  100% {
    opacity: 0.35;
    transform: translateY(0);
  }
  30% {
    opacity: 1;
    transform: translateY(-2px);
  }
}

@keyframes pulse {
  0%,
  100% {
    opacity: 0.6;
  }
  50% {
    opacity: 1;
  }
}
</style>
