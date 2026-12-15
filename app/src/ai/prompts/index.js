/**
 * @module ai/prompts
 * @description The words a model is sent, as Markdown files in this folder,
 * and the built-in profiles' prompts and notes read out of them.
 *
 * Every word a model is sent is to be written here, as it is sent, and not in
 * JavaScript: the code says what a tool takes and what it does, and these
 * files say what the model is told. The folders:
 *
 * - `profiles/`: each built-in profile's system prompt, and the author's note
 *   a roleplay chat starts with. `default.md` is Default's. This module reads
 *   them, for ai/profiles.
 * - `jobs/`: what a job asks a model. Convert's (`convert.md`, and
 *   `structure.md`, which finds the headings of a PDF's text before it is
 *   converted; jobs/convert.js, jobs/sections.js), explore's
 *   (jobs/explore.js), and a chat's title (composables/useAIChat.js).
 * - `tools/<group>/<tool>.md`: a tool's description, then a `## ` heading for
 *   each of its parameters, beside its code in `ai/tools/<group>/<tool>.js`.
 *   `ai/tools/defined.js` puts the two together into the definition the model
 *   is sent. `tools/skills/reply.md` is the line a skill that writes the reply
 *   has after its own description (ai/skills/format.js).
 * - `apps/`: what a connected app is told. Its instructions
 *   (`instructions.md`), what `project` and `suggest` mean on every tool that
 *   takes them (`parameters.md`), and under `apps/tools/` a file for each
 *   tool only an app has, and for each tool an app is told of otherwise than
 *   a chat's model. See apps/tools.js and apps/protocol.js.
 *
 * `./text.js` reads them all, and says what a file may hold besides its text:
 * parts under headings, values the code fills in, and lines for a connection
 * that writes or one that only reads. Prettier leaves them as written
 * (`.prettierignore`). `npm run prompts` prints every tool as the model sees
 * it (scripts/prompts.js).
 *
 * A skill's SKILL.md is not here. It is the skill, as a writer's own skill is
 * its file, so it stays beside the skill's code in `ai/skills/<name>/`, with
 * what a built-in profile words it as in a copy beside it
 * (ai/skills/overrides.js).
 *
 * The move into these files is still under way. Still in JavaScript:
 *
 * - Convert's and explore's requests around their prompts: what each request
 *   says of the text it sends (jobs/convert.js, jobs/explore.js);
 * - Compact's line ahead of its wording in the thread, and the heading over
 *   what the writer asked of a summary, `## What this one is for`
 *   (ai/skills/compact/index.js);
 * - what an app is told of a `suggest` that is neither true nor false
 *   (`SUGGEST_IS_A_BOOLEAN`, apps/tools.js);
 * - the note a turn is sent when it has to stop calling tools (`wrapUpNote`,
 *   composables/useAIChat.js);
 * - the project block (ai/context/build.js);
 * - and what the tools answer: their results and their errors.
 *
 * These ship as source rather than data, so a chat on a built-in profile picks
 * up an improvement to its words when the app updates, until the writer
 * changes them: then the profile keeps theirs, saved beside it
 * (composables/useChatSettings.js).
 *
 * The list of built-in prompts below (`BUILT_IN_PROMPTS`) is the old prompt
 * library's, from before a prompt was its profile's: composables/usePrompts.js
 * reads it, and nothing in the app calls that now. A backup still leaves a
 * built-in prompt's id out (`isBuiltInPromptId`).
 */

import chatPrompt from './profiles/default.md?raw'
import roleplayPrompt from './profiles/roleplay.md?raw'
import roleplayNsfwPrompt from './profiles/roleplay-nsfw.md?raw'
import roleplayNote from './profiles/roleplay-note.md?raw'
import roleplayNsfwNote from './profiles/roleplay-nsfw-note.md?raw'

export const DEFAULT_CHAT_PROMPT = chatPrompt.trim()

export const DEFAULT_ROLEPLAY_PROMPT = roleplayPrompt.trim()

/**
 * Roleplay, with the opt-ins: lines and veils, consent, and explicit content
 * when the writer has asked for it. A file of its own rather than Roleplay's
 * with more on the end, so each reads as the whole of what its model is told.
 */
export const DEFAULT_ROLEPLAY_NSFW_PROMPT = roleplayNsfwPrompt.trim()

/**
 * The author's note a roleplay chat starts with, carried by the Roleplay
 * profile and copied onto each chat made from it.
 *
 * Three lines, and they stay about three. They sit in the writer's latest
 * message, a few lines from generation, which is where anything written here
 * echoes hardest — so they are constraints and prohibitions rather than
 * adjectives. See `.llm/fiction-context-design.md` §1 and §6.4.
 */
export const DEFAULT_ROLEPLAY_NOTE = roleplayNote.trim()

/**
 * The author's note a Roleplay (NSFW) chat starts with: the Roleplay note,
 * with the writer's opt-ins. The list of what they have opted into lives here
 * rather than in the prompt so it is theirs to change, one chat at a time or,
 * saved as a profile of their own, for every chat they start.
 */
export const DEFAULT_ROLEPLAY_NSFW_NOTE = roleplayNsfwNote.trim()

/**
 * A prompt that ships with the app.
 *
 * @typedef {Object} BuiltInPrompt
 * @property {string} id - Stable identifier, prefixed so it cannot collide with a stored prompt
 * @property {string} name - Display name
 * @property {string} content - The prompt text
 */

export const CHAT_PROMPT_ID = 'builtin_chat'
export const ROLEPLAY_PROMPT_ID = 'builtin_roleplay'
export const ROLEPLAY_NSFW_PROMPT_ID = 'builtin_roleplay_nsfw'

/** @type {BuiltInPrompt[]} */
export const BUILT_IN_PROMPTS = [
  { id: CHAT_PROMPT_ID, name: 'Chat', content: DEFAULT_CHAT_PROMPT },
  { id: ROLEPLAY_PROMPT_ID, name: 'Roleplay', content: DEFAULT_ROLEPLAY_PROMPT },
  { id: ROLEPLAY_NSFW_PROMPT_ID, name: 'Roleplay (NSFW)', content: DEFAULT_ROLEPLAY_NSFW_PROMPT },
]

/**
 * Whether an ID refers to a built-in prompt rather than a stored one.
 * @param {string|null|undefined} id - Prompt ID to test
 * @returns {boolean} True for built-in IDs
 */
export function isBuiltInPromptId(id) {
  return typeof id === 'string' && id.startsWith('builtin_')
}

/**
 * The built-in prompt with this ID, if there is one.
 * @param {string|null|undefined} id - Prompt ID to look up
 * @returns {BuiltInPrompt|null} The prompt, or null if the ID is not a built-in
 */
export function getBuiltInPrompt(id) {
  return BUILT_IN_PROMPTS.find(p => p.id === id) || null
}

/**
 * The prompt a chat fell back to in the old library when it had not chosen
 * one. A chat now reads its profile's.
 */
export const DEFAULT_PROMPT_ID = CHAT_PROMPT_ID
