import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useFileView, clearFileViews, placeLeft, rememberPlace } from '@/composables/useFileView.js'

const documents = new Map()
vi.mock('@/composables/useDocuments', () => ({
  useDocuments: () => ({ get: id => documents.get(id) || null }),
}))

describe('useFileView', () => {
  beforeEach(() => {
    clearFileViews()
    window.sessionStorage.clear()
    documents.clear()
    documents.set('pdf_1', { id: 'pdf_1', type: 'file', mime: 'application/pdf' })
    documents.set('text_1', { id: 'text_1', type: 'text' })
  })

  it('shows a file as the file until told otherwise', () => {
    const view = useFileView('story_1')
    expect(view.showsText('pdf_1')).toBe(false)

    view.setShowsText('pdf_1', true)
    expect(view.showsText('pdf_1')).toBe(true)

    view.setShowsText('pdf_1', false)
    expect(view.showsText('pdf_1')).toBe(false)
  })

  it('remembers the choice for the session, and forgets it when told to', () => {
    useFileView('story_1').setShowsText('pdf_1', true)
    clearFileViews()

    // A fresh set of views reads the choice back from the session.
    expect(useFileView('story_1').showsText('pdf_1')).toBe(true)
  })

  it('offers the switch for a file only, worded for the way it would go', () => {
    const view = useFileView('story_1')
    expect(view.fileViewItem('text_1')).toBeNull()
    expect(view.fileViewItem('missing')).toBeNull()

    const item = view.fileViewItem('pdf_1')
    expect(item.label).toBe('Show as text')
    item.command()
    expect(view.showsText('pdf_1')).toBe(true)
    expect(view.fileViewItem('pdf_1').label).toBe('Show the file')
  })

  it('keeps where each file’s view was left, the last place said', () => {
    expect(placeLeft('pdf_1')).toBeNull()

    rememberPlace('pdf_1', { page: 12, down: 0.4 })
    rememberPlace('pdf_2', { page: 3, down: -0.02 })
    expect(placeLeft('pdf_1')).toEqual({ page: 12, down: 0.4 })
    expect(placeLeft('pdf_2')).toEqual({ page: 3, down: -0.02 })

    rememberPlace('pdf_1', { page: 13, down: 0 })
    expect(placeLeft('pdf_1')).toEqual({ page: 13, down: 0 })
  })

  it('forgets where the views were left when told to', () => {
    rememberPlace('pdf_1', { page: 12, down: 0.4 })
    clearFileViews()
    expect(placeLeft('pdf_1')).toBeNull()
  })
})
