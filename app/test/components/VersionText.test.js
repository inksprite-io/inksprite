import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import VersionText from '@/components/writer/editor/VersionText.vue'
import { parseMarkdown } from '@/editor/markdown.js'

vi.mock('@/composables/useDocumentLinks.js', () => ({
  useDocumentLinks: () => ({ copiedHref: href => href }),
}))
vi.mock('@/composables/usePictures.js', () => ({
  usePictures: () => ({ urlOf: () => '', load: async () => {} }),
}))

describe('VersionText', () => {
  it('copies a version without its comments’ highlights or its suggestions’ marks, as the editor does', () => {
    const doc = parseMarkdown(
      'A {==cold==}{>>cabcd1<<} night, {--damp--}{>>sabcd1<<}{++dry++}{>>sabcd1<<}.'
    )
    const wrapper = mount(VersionText, {
      props: { doc, documentId: 'doc_1', storyId: 'story_1' },
      attachTo: document.body,
    })
    const { view } = wrapper.vm.$.setupState

    const holder = document.createElement('div')
    holder.appendChild(view.someProp('clipboardSerializer').serializeFragment(doc.content))

    expect(holder.querySelector('mark, ins, del')).toBeNull()
    expect(holder.querySelector('span[data-comment-id="cabcd1"]').textContent).toBe('cold')
    expect(holder.textContent).toBe('A cold night, dampdry.')
    wrapper.unmount()
  })
})
