import { describe, it, expect } from 'vitest'
import { SKILL_OVERRIDES, shippedSkills } from '@/ai/skills/overrides.js'
import { splitSkill } from '@/ai/skills/format.js'
import { getSkill } from '@/ai/skills/index.js'
import {
  BUILT_IN_PROFILES,
  CHAT_PROFILE_ID,
  ROLEPLAY_NSFW_PROFILE_ID,
  ROLEPLAY_PROFILE_ID,
  getBuiltInProfile,
} from '@/ai/profiles/index.js'

/** Each built-in skill's own file, by its folder. */
const OWN = /** @type {Record<string, string>} */ (
  import.meta.glob('/src/ai/skills/*/SKILL.md', { query: '?raw', import: 'default', eager: true })
)

describe('a skill worded otherwise by a built-in profile', () => {
  it('is read from the file under the profile’s id, beside the skill’s own', () => {
    const roleplay = shippedSkills(ROLEPLAY_PROFILE_ID)

    expect(Object.keys(roleplay ?? {})).toEqual(['compact'])
    expect(roleplay?.compact.prompt).toMatch(/^Summarize this roleplay chat/)
    expect(roleplay?.compact.prompt).toMatch(/preserve a few lines of dialog/)
    expect(roleplay?.compact.prompt).not.toBe(getSkill('compact')?.body)
  })

  it('is what the profile ships with, and only that profile', () => {
    expect(getBuiltInProfile(ROLEPLAY_PROFILE_ID)?.settings.skills).toEqual(
      shippedSkills(ROLEPLAY_PROFILE_ID)
    )
    expect(getBuiltInProfile(ROLEPLAY_NSFW_PROFILE_ID)?.settings.skills).toEqual(
      shippedSkills(ROLEPLAY_NSFW_PROFILE_ID)
    )
    expect(shippedSkills(CHAT_PROFILE_ID)).toBeUndefined()
    expect(getBuiltInProfile(CHAT_PROFILE_ID)?.settings.skills).toBeUndefined()
  })

  it('names a skill there is and a built-in profile there is', () => {
    expect(SKILL_OVERRIDES.length).toBeGreaterThan(0)
    const profiles = new Set(BUILT_IN_PROFILES.map(profile => profile.id))
    for (const override of SKILL_OVERRIDES) {
      expect(getSkill(override.skill), override.skill).not.toBeNull()
      expect(profiles.has(override.profile), override.profile).toBe(true)
    }
  })

  it('is a whole copy of the skill’s file, but for its instructions', () => {
    for (const override of SKILL_OVERRIDES) {
      const own = splitSkill(OWN[`/src/ai/skills/${override.skill}/SKILL.md`])
      if ('error' in own) throw new Error(own.error)
      // Only the instructions are read from it: a field changed here would
      // change nothing, so it is held to the skill's own.
      expect(override.front, `${override.skill} for ${override.profile}`).toEqual(own.front)
      expect(override.body.trim()).not.toBe('')
    }
  })
})
