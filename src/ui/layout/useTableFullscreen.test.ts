import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTableFullscreenSession, readTableFullscreen, subscribeTableFullscreen, toggleTableFullscreen } from './useTableFullscreen'

afterEach(() => vi.unstubAllGlobals())

function browserDocument() {
  const doc = Object.assign(new EventTarget(), {
    documentElement: { requestFullscreen: vi.fn(async () => change(true)) },
    fullscreenElement: null as object | null,
    fullscreenEnabled: true,
    exitFullscreen: vi.fn(async () => change(false)),
  })
  function change(enter: boolean) {
    doc.fullscreenElement = enter ? doc.documentElement : null
    doc.dispatchEvent(new Event('fullscreenchange'))
  }
  vi.stubGlobal('document', doc)
  return { doc, change }
}

describe('table fullscreen', () => {
  it('requests fullscreen on the document root and uses the browser exit control', async () => {
    const { doc } = browserDocument()
    expect(readTableFullscreen()).toBe('inactive')
    await toggleTableFullscreen()
    expect(doc.documentElement.requestFullscreen).toHaveBeenCalledOnce()
    expect(readTableFullscreen()).toBe('active')
    await toggleTableFullscreen()
    expect(doc.exitFullscreen).toHaveBeenCalledOnce()
    expect(readTableFullscreen()).toBe('inactive')
  })

  it('tracks browser-initiated exits and cleans up the listener when the table unmounts', () => {
    const { change } = browserDocument()
    const observed: string[] = []
    const unsubscribe = subscribeTableFullscreen(() => observed.push(readTableFullscreen()))
    change(true)
    change(false)
    expect(observed).toEqual(['active', 'inactive'])
    unsubscribe()
    change(true)
    expect(observed).toEqual(['active', 'inactive'])
  })

  it('reports an unsupported or restricted browser without attempting to enter', async () => {
    vi.stubGlobal('document', undefined)
    expect(readTableFullscreen()).toBe('unsupported')
    const { doc } = browserDocument()
    doc.fullscreenEnabled = false
    expect(readTableFullscreen()).toBe('unsupported')
    await expect(toggleTableFullscreen()).rejects.toThrow('unavailable')
    expect(doc.documentElement.requestFullscreen).not.toHaveBeenCalled()
  })

  it('reports a rejected request while reflecting the actual browser state', async () => {
    const { doc, change } = browserDocument()
    doc.documentElement.requestFullscreen.mockRejectedValueOnce(new Error('permission denied'))
    await expect(toggleTableFullscreen()).rejects.toThrow('could not enter fullscreen')
    expect(readTableFullscreen()).toBe('inactive')
    change(true)
    doc.exitFullscreen.mockRejectedValueOnce(new Error('operation failed'))
    await expect(toggleTableFullscreen()).rejects.toThrow('could not exit fullscreen')
    expect(readTableFullscreen()).toBe('active')
  })

  it('supports the prefixed Safari API and its change event', async () => {
    const doc = Object.assign(new EventTarget(), {
      documentElement: { webkitRequestFullscreen: () => change(true) },
      webkitFullscreenElement: null as object | null,
      webkitExitFullscreen: () => change(false),
    })
    function change(enter: boolean) {
      doc.webkitFullscreenElement = enter ? doc.documentElement : null
      doc.dispatchEvent(new Event('webkitfullscreenchange'))
    }
    vi.stubGlobal('document', doc)
    const onChange = vi.fn()
    const unsubscribe = subscribeTableFullscreen(onChange)
    await toggleTableFullscreen()
    expect(readTableFullscreen()).toBe('active')
    await toggleTableFullscreen()
    expect(readTableFullscreen()).toBe('inactive')
    expect(onChange).toHaveBeenCalledTimes(2)
    unsubscribe()
    change(true)
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('detects a prefixed API failure delivered asynchronously by event', async () => {
    const doc = Object.assign(new EventTarget(), {
      documentElement: { webkitRequestFullscreen: () => {} },
      webkitExitFullscreen: () => {},
    })
    vi.stubGlobal('document', doc)
    const request = toggleTableFullscreen()
    doc.dispatchEvent(new Event('webkitfullscreenerror'))
    await expect(request).rejects.toThrow('could not enter fullscreen')
    expect(readTableFullscreen()).toBe('inactive')
  })

  it('exits fullscreen acquired by the table when the match ends', async () => {
    const { doc } = browserDocument()
    const session = createTableFullscreenSession()
    const leave = session.enterTable()
    await session.toggle()
    leave()
    expect(doc.exitFullscreen).toHaveBeenCalledOnce()
    expect(readTableFullscreen()).toBe('inactive')
  })

  it('preserves externally requested fullscreen, including re-entry after Escape', async () => {
    const { doc, change } = browserDocument()
    const session = createTableFullscreenSession()
    change(true)
    session.enterTable()()
    const leave = session.enterTable()
    change(false)
    await session.toggle()
    change(false)
    change(true)
    leave()
    expect(doc.exitFullscreen).not.toHaveBeenCalled()
    expect(readTableFullscreen()).toBe('active')
  })

  it('exits an outstanding request if the browser grants it after the player leaves', async () => {
    const { doc, change } = browserDocument()
    let grant!: () => void
    doc.documentElement.requestFullscreen.mockImplementationOnce(() => new Promise<void>(resolve => {
      grant = () => { change(true); resolve() }
    }))
    const session = createTableFullscreenSession()
    const leave = session.enterTable()
    const request = session.toggle()
    leave()
    grant()
    await request
    expect(doc.exitFullscreen).toHaveBeenCalledOnce()
    expect(readTableFullscreen()).toBe('inactive')
  })
})
