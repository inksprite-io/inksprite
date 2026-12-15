/* global KeyboardEvent */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { mount } from '@vue/test-utils'

const inDesktop = { value: false }
vi.mock('@/platform/menu.js', () => ({ hasMenuCommands: () => inDesktop.value }))

const { isZoomCommand, useZoomKeys, zoomInView, zoomKey } = await import(
  '@/composables/useZoomKeys.js'
)

/** A zoom key as it is off a Mac, which is what the tests run as. */
const press = (target, key, init = {}) => {
  const event = new KeyboardEvent('keydown', {
    key,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  target.dispatchEvent(event)
  return event
}

/** A view with a zoom of its own, focusable as the PDF's pages are, and a field beside it. */
const layout = () => {
  const zoom = vi.fn()
  const View = defineComponent({
    setup() {
      const root = ref(null)
      useZoomKeys(() => root.value, zoom)
      return () => h('div', { ref: root }, [h('div', { tabindex: 0, 'data-pages': '' })])
    },
  })
  const wrapper = mount(
    { render: () => h('div', [h(View), h('input', { 'data-outside': '' })]) },
    { attachTo: document.body }
  )
  const at = selector => wrapper.find(selector).element
  return { wrapper, zoom, at }
}

describe('zoomKey', () => {
  it('is a browser’s zoom: plus, or equals, which is plus without Shift, minus and 0', () => {
    expect(zoomKey(new KeyboardEvent('keydown', { key: '=', ctrlKey: true }))).toBe('zoomIn')
    expect(zoomKey(new KeyboardEvent('keydown', { key: '+', ctrlKey: true }))).toBe('zoomIn')
    expect(zoomKey(new KeyboardEvent('keydown', { key: '-', ctrlKey: true }))).toBe('zoomOut')
    expect(zoomKey(new KeyboardEvent('keydown', { key: '0', ctrlKey: true }))).toBe('actualSize')
  })

  it('is nothing without the key for commands, with Option, or on another key', () => {
    expect(zoomKey(new KeyboardEvent('keydown', { key: '=' }))).toBeNull()
    expect(zoomKey(new KeyboardEvent('keydown', { key: '=', metaKey: true }))).toBeNull()
    expect(zoomKey(new KeyboardEvent('keydown', { key: '=', ctrlKey: true, altKey: true }))).toBe(
      null
    )
    expect(zoomKey(new KeyboardEvent('keydown', { key: '9', ctrlKey: true }))).toBeNull()
  })

  it('names the menu’s zoom commands, and no others', () => {
    expect(['zoomIn', 'zoomOut', 'actualSize'].every(isZoomCommand)).toBe(true)
    expect(isZoomCommand('closeTab')).toBe(false)
  })
})

describe('useZoomKeys', () => {
  let mounted
  afterEach(() => {
    mounted?.wrapper.unmount()
    inDesktop.value = false
  })

  it('zooms the view the writer is in, and takes the key from the browser', () => {
    mounted = layout()
    mounted.at('[data-pages]').focus()

    expect(press(mounted.at('[data-pages]'), '=').defaultPrevented).toBe(true)
    expect(press(mounted.at('[data-pages]'), '-').defaultPrevented).toBe(true)
    expect(press(mounted.at('[data-pages]'), '0').defaultPrevented).toBe(true)
    expect(mounted.zoom.mock.calls).toEqual([['zoomIn'], ['zoomOut'], ['actualSize']])
  })

  it('leaves the key to the browser anywhere else', () => {
    mounted = layout()
    mounted.at('[data-outside]').focus()

    expect(press(mounted.at('[data-outside]'), '=').defaultPrevented).toBe(false)
    expect(mounted.zoom).not.toHaveBeenCalled()
    expect(zoomInView('zoomIn')).toBe(false)
  })

  it('leaves the keys to the menu in the desktop app, and zooms the view when asked', () => {
    inDesktop.value = true
    mounted = layout()
    mounted.at('[data-pages]').focus()

    expect(press(mounted.at('[data-pages]'), '=').defaultPrevented).toBe(false)
    expect(mounted.zoom).not.toHaveBeenCalled()

    expect(zoomInView('zoomOut')).toBe(true)
    expect(mounted.zoom).toHaveBeenCalledWith('zoomOut')
  })

  it('stops with the view', () => {
    mounted = layout()
    const pages = mounted.at('[data-pages]')
    pages.focus()
    mounted.wrapper.unmount()

    expect(press(document.body, '=').defaultPrevented).toBe(false)
    expect(zoomInView('zoomIn')).toBe(false)
    expect(mounted.zoom).not.toHaveBeenCalled()
    mounted = null
  })
})
