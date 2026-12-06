<template>
  <div class="flex flex-col">
    <!-- Each extension opens onto its own settings while it is on, with its
         switch in its header, as a tool group's is in a chat's settings. -->
    <ExpandableSection
      title="Roleplay"
      storage-key="ui.settings.extensions.roleplay"
      subsection
      :disabled="!roleplayOn"
      container-class="pt-1"
      content-wrapper-class="flex flex-col"
      data-extension="roleplay"
    >
      <template #actions>
        <ToggleSwitch
          :model-value="roleplayOn"
          class="flex-none"
          aria-label="Roleplay"
          data-extension-switch="roleplay"
          @update:model-value="switchRoleplay"
        />
      </template>
      <div class="flex flex-col gap-3 pt-2 pb-1">
        <div class="flex flex-col gap-1">
          <label
            for="roleplay-profile"
            class="text-xs font-medium text-surface-700 dark:text-surface-200"
            >Profile for character cards</label
          >
          <Select
            input-id="roleplay-profile"
            :model-value="roleplayProfile"
            :options="profiles"
            option-label="name"
            option-value="id"
            aria-label="Profile for character cards"
            class="w-full dark:!bg-surface-900"
            size="small"
            data-roleplay-profile
            @update:model-value="applicationState.setRoleplayProfileId"
          />
        </div>
        <div class="flex items-center justify-between gap-2">
          <label
            for="nsfw-switch"
            class="text-xs font-medium text-surface-700 dark:text-surface-200"
            >Enable NSFW chat profiles</label
          >
          <ToggleSwitch
            :model-value="applicationState.nsfwProfiles.value"
            input-id="nsfw-switch"
            class="flex-none"
            data-nsfw-profiles
            @update:model-value="applicationState.setNsfwProfiles"
          />
        </div>
        <div class="flex flex-wrap gap-2">
          <Button
            label="Delete card library"
            icon="pi pi-trash"
            size="small"
            outlined
            severity="danger"
            :disabled="!library.hasCards"
            data-delete-card-library
            @click="confirmDeleteLibrary"
          />
        </div>
      </div>
    </ExpandableSection>

    <ExpandableSection
      title="Web"
      storage-key="ui.settings.extensions.web"
      subsection
      :disabled="!webOn"
      container-class="pt-1"
      content-wrapper-class="flex flex-col"
      data-extension="web"
    >
      <template #actions>
        <ToggleSwitch
          :model-value="webOn"
          class="flex-none"
          aria-label="Web"
          data-extension-switch="web"
          @update:model-value="on => applicationState.setExtension('web', on)"
        />
      </template>
      <div class="flex flex-col gap-3 pt-2 pb-1">
        <div class="flex flex-col gap-1">
          <label
            for="web-service"
            class="text-xs font-medium text-surface-700 dark:text-surface-200"
            >Search with</label
          >
          <Select
            input-id="web-service"
            :model-value="webChoice"
            :options="webServices"
            option-label="name"
            option-value="id"
            placeholder="Choose a service"
            aria-label="Search with"
            class="w-full dark:!bg-surface-900"
            size="small"
            data-web-service-choice
            @update:model-value="web.choose"
          />
          <p
            v-if="webProblem"
            class="m-0 text-xs text-red-600 dark:text-red-400"
            data-web-service-problem
          >
            {{ webProblem }}
            <button
              type="button"
              class="underline"
              data-action="open-connections"
              @click="settingsPanel.open('connections', 'web')"
            >
              Open Connections
            </button>
          </p>
        </div>
        <!-- What reading asks the writer first. Whether a chat searches,
             reads or saves at all is among its tools. -->
        <div
          v-for="row in readingRows"
          :key="row.id"
          class="flex items-center justify-between gap-2"
          :data-web-reading="row.id"
        >
          <label
            :for="`web-reading-${row.id}`"
            class="text-xs font-medium text-surface-700 dark:text-surface-200"
            >{{ row.label }}</label
          >
          <Select
            :key="drawn"
            :input-id="`web-reading-${row.id}`"
            :model-value="row.value"
            :options="row.options"
            option-label="label"
            option-value="value"
            :aria-label="row.label"
            size="small"
            class="flex-none w-48 dark:!bg-surface-900"
            @update:model-value="row.set"
          />
        </div>
        <div class="flex flex-wrap gap-2">
          <Button
            label="Manage allowed sites"
            icon="pi pi-globe"
            size="small"
            outlined
            severity="secondary"
            data-manage-sites
            @click="sitesVisible = true"
          />
        </div>
        <AllowedSitesDialog v-model:visible="sitesVisible" />
      </div>
    </ExpandableSection>

    <ExpandableSection
      v-if="pythonHere"
      title="Python"
      storage-key="ui.settings.extensions.python"
      subsection
      :disabled="!pythonOn"
      container-class="pt-1"
      content-wrapper-class="flex flex-col"
      data-extension="python"
    >
      <template #actions>
        <ToggleSwitch
          :model-value="pythonOn"
          class="flex-none"
          aria-label="Python"
          data-extension-switch="python"
          @update:model-value="on => applicationState.setExtension('python', on)"
        />
      </template>
      <div class="flex flex-col gap-3 pt-2 pb-1">
        <div class="flex flex-col gap-1">
          <label
            for="python-time-limit"
            class="text-xs font-medium text-surface-700 dark:text-surface-200"
            >Time limit</label
          >
          <Select
            input-id="python-time-limit"
            :model-value="applicationState.pythonTimeLimit.value"
            :options="PYTHON_TIME_LIMITS"
            option-label="label"
            option-value="seconds"
            aria-label="Time limit"
            class="w-full dark:!bg-surface-900"
            size="small"
            data-python-time-limit
            @update:model-value="applicationState.setPythonTimeLimit"
          />
        </div>
      </div>
    </ExpandableSection>

    <!-- Nothing of its own to set, so nothing to open. -->
    <ExpandableSection
      v-if="terminalHere"
      title="Terminal"
      subsection
      disabled
      container-class="pt-1"
      data-extension="terminal"
    >
      <template #actions>
        <ToggleSwitch
          :model-value="terminalOn"
          class="flex-none"
          aria-label="Terminal"
          data-extension-switch="terminal"
          @update:model-value="on => applicationState.setExtension('terminal', on)"
        />
      </template>
    </ExpandableSection>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import ExpandableSection from '@/components/common/ExpandableSection.vue'
import AllowedSitesDialog from './AllowedSitesDialog.vue'
import { useApplicationState } from '@/composables/useApplicationState'
import { useProfiles } from '@/composables/useProfiles'
import { useCardLibraryStore } from '@/stores/cardLibraryStore.js'
import { useSettingsPanel } from '@/composables/useSettingsPanel.js'
import { useWebSearch } from '@/composables/useWebSearch.js'
import { useReadingConfirm } from '@/composables/useReadingConfirm.js'
import { OFF_ASK_ALWAYS, WEB_TOOL_LABELS, useToolSettings } from '@/composables/useToolSettings.js'
import { serviceInUse } from '@/web/config.js'
import { READ_WEB_PAGE } from '@/ai/tools/web/index.js'
import { hasPython } from '@/platform/python.js'
import { hasTerminal } from '@/platform/terminal.js'
import { PYTHON_GROUP, PYTHON_TIME_LIMITS } from '@/ai/tools/python/run.js'

/**
 * The extensions: parts of the app not every writer wants, each switched on
 * here. Roleplay is character cards, the card library and the roleplay
 * profiles; its settings are the ones only roleplay has. Switching it off
 * hides all of it and deletes nothing, the card library included.
 *
 * Web search is the model searching the web and reading pages, through the
 * service chosen here, on from the start. Its services' keys are in
 * Settings › Connections, which lists them only while it is on. See `web/`.
 *
 * Python is the model running code, in the desktop app only, in the chats
 * that have it on among their tools. See `ai/tools/python/run.js`.
 *
 * Terminal is a shell of the writer's own in a tab of the chat panel, in the
 * desktop app only. Off, no new one is offered, and one open runs on until
 * its tab is closed. See `platform/terminal.js`.
 *
 * See `extensions/`.
 */

const applicationState = useApplicationState()
const profilesApi = useProfiles()
const { profiles } = profilesApi
const library = useCardLibraryStore()
const confirm = useConfirm()
const toast = useToast()

/** The switch as it is set, whether or not the AI is on to use it. */
const roleplayOn = computed(() => applicationState.extensionOn('roleplay') === true)

/** Whether Python can run here at all: in the desktop app. */
const pythonHere = hasPython()
const pythonOn = computed(() => applicationState.extensionOn(PYTHON_GROUP) === true)

/** Whether there are terminals here at all: in the desktop app. */
const terminalHere = hasTerminal()
const terminalOn = computed(() => applicationState.extensionOn('terminal') === true)

const web = useWebSearch()
const settingsPanel = useSettingsPanel()
const webOn = computed(() => applicationState.extensionOn('web') !== false)

/** The services this copy of the app can reach. */
const webServices = web.services.filter(web.reachable)

const toolSettings = useToolSettings()

/** Raised to draw the selects again as they are set, after a change is refused. */
const drawn = ref(0)
const { confirmUnasked } = useReadingConfirm()

/**
 * Make a change, confirming first one that stops reading asking.
 *
 * @param {'web'|'local'} kind
 * @param {string} setting
 * @param {() => void} change
 */
async function unlessRefused(kind, setting, change) {
  if (setting === 'always' && !(await confirmUnasked(kind))) drawn.value++
  else change()
}

/**
 * What reading asks first: pages on the web, set here as among a chat's
 * tools, and pages on the writer's own computer and network, which asking
 * about the web never covers.
 */
const readingRows = computed(() => [
  {
    id: 'web',
    label: WEB_TOOL_LABELS[READ_WEB_PAGE],
    options: toolSettings.optionsFor(READ_WEB_PAGE),
    value: toolSettings.settingOf(READ_WEB_PAGE),
    set: (/** @type {string} */ setting) =>
      unlessRefused('web', setting, () => toolSettings.setSetting(READ_WEB_PAGE, setting)),
  },
  {
    id: 'local',
    label: 'Read pages on my network',
    options: OFF_ASK_ALWAYS,
    value: web.setup.value.readLocalOff
      ? 'off'
      : web.setup.value.readLocalWithoutAsking
        ? 'always'
        : 'ask',
    set: (/** @type {string} */ setting) =>
      unlessRefused('local', setting, () =>
        web.setLocalReading(/** @type {'off'|'ask'|'always'} */ (setting))
      ),
  },
])

/** Whether the sites always allowed are showing, in their dialog. */
const sitesVisible = ref(false)

/** The service chosen, where it can be reached from here. */
const webChoice = computed(() => {
  const id = web.setup.value.service
  return webServices.some(service => service.id === id) ? id : null
})

/**
 * What stands between the service chosen and a search: it refused its key,
 * or it has none and needs one. Both are put right in Connections.
 */
const webProblem = computed(() => {
  const service = webServices.find(one => one.id === webChoice.value)
  if (!service) return ''
  const check = web.checks.value[service.id]
  if (check && 'error' in check) return check.error
  return serviceInUse(web.setup.value) ? '' : `${service.name} needs a key.`
})

// As the picker shows it: the NSFW switch puts a built-in's counterpart in
// its place, as it does in a chat.
const roleplayProfile = computed(() => profilesApi.getProfile(profilesApi.roleplayDefaultId())?.id)

/** Empty the library. */
const deleteLibrary = async () => {
  try {
    await library.removeAll()
  } catch (error) {
    toast.add({
      severity: 'error',
      detail: `The card library couldn't be deleted. ${error.message}`,
      life: 6000,
    })
  }
}

const confirmDeleteLibrary = async () => {
  await library.ensureLoaded()
  confirm.require({
    header: 'Delete card library?',
    message:
      library.allCards.length === 1
        ? 'Delete the card in the library?'
        : `Delete all ${library.allCards.length} cards in the library?`,
    icon: 'pi pi-trash',
    rejectProps: { label: 'Cancel', severity: 'secondary', outlined: true },
    acceptProps: { label: 'Delete', severity: 'danger' },
    accept: deleteLibrary,
  })
}

/**
 * Switched off, roleplay goes at once; the card library is kept for when it
 * is back on.
 *
 * @param {boolean} on
 */
const switchRoleplay = on => applicationState.setExtension('roleplay', on)
</script>
