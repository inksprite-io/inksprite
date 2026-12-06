/**
 * @module ai/skills/overrides
 * @description What a built-in profile words a built-in skill as, in place
 * of the skill's own file: a SKILL.md of the profile's, kept beside the
 * skill's under its profile's id,
 *
 *     ai/skills/compact/SKILL.md
 *     ai/skills/compact/overrides/builtin_profile_roleplay/SKILL.md
 *
 * so that whoever opens a skill sees that a profile reads it otherwise, and
 * what it reads. An override is a whole copy of the skill's file, to be read
 * on its own; only its instructions differ, and a test holds the rest to the
 * skill's.
 *
 * This is what a profile ships with. The writer's own wording of a skill for
 * a profile, in Settings › Skills, is the writer's data and goes over it,
 * and a reset goes back to it (`ProfileSettings.skills`, `skillPrompt` in
 * ./index.js). A profile made from a chat on one takes its wordings with it.
 */

import { splitSkill } from './format.js'

/** Every override, by its path from this folder. */
const FILES = /** @type {Record<string, string>} */ (
  import.meta.glob('./*/overrides/*/SKILL.md', { query: '?raw', import: 'default', eager: true })
)

/**
 * One override, read.
 *
 * @typedef {Object} SkillOverride
 * @property {string} skill - The skill it words otherwise
 * @property {string} profile - The built-in profile that reads it so
 * @property {Record<string, unknown>} front - Its frontmatter, as the skill's own
 * @property {string} body - Its instructions
 */

/**
 * Every override that ships.
 *
 * @type {SkillOverride[]}
 * @throws {Error} For one that doesn't read, which is a bug in the app
 */
export const SKILL_OVERRIDES = Object.entries(FILES).map(([path, text]) => {
  const [, skill, profile] = /^\.\/([^/]+)\/overrides\/([^/]+)\/SKILL\.md$/.exec(path) ?? []
  const read = splitSkill(text)
  if ('error' in read) throw new Error(`${path} does not read: ${read.error}`)
  return { skill, profile, front: read.front, body: read.body }
})

/**
 * What a built-in profile ships with of the skills: each skill it words
 * otherwise, by the skill's name, as `ProfileSettings.skills` holds it.
 *
 * @param {string} profileId
 * @returns {Record<string, {prompt: string}>|undefined} Nothing for a profile
 *   that words none otherwise
 */
export function shippedSkills(profileId) {
  const own = SKILL_OVERRIDES.filter(override => override.profile === profileId)
  if (own.length === 0) return undefined
  return Object.fromEntries(own.map(override => [override.skill, { prompt: override.body }]))
}
