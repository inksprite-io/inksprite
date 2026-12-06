import { describe, it, expect, vi } from 'vitest'

// An app's file for a tool it shares with a chat, with a part for a
// parameter the tool doesn't take: a heading misspelt.
vi.mock('@/ai/prompts/text.js', async importOriginal => {
  const text = /** @type {typeof import('@/ai/prompts/text.js')} */ (await importOriginal())
  return {
    ...text,
    promptText: (/** @type {string} */ path) =>
      path === 'apps/tools/read_document'
        ? `${text.promptText(path)}\n\n## pth\n\nThe document's path.`
        : text.promptText(path),
  }
})

import { toolsFor } from '@/apps/tools.js'

describe("an app's prompt file for a tool a chat has too", () => {
  it('is refused where it describes a parameter the tool does not take', () => {
    const app = { id: 'app', name: 'An app', projects: [], readOnly: false, address: '' }
    expect(() => toolsFor(app)).toThrow(
      "apps/tools/read_document.md describes what read_document doesn't take: pth"
    )
  })
})
