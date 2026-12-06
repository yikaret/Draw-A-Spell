import { useEffect, useState, useSyncExternalStore } from 'react'

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitFullscreenEnabled?: boolean
  webkitExitFullscreen?: () => void | Promise<void>
}
type FullscreenRoot = HTMLElement & {
  webkitRequestFullscreen?: () => void | Promise<void>
}
type FullscreenState = 'unsupported' | 'inactive' | 'active'

// Some WebKit builds return void and deliver completion only through an event.
function toggleWebKit(doc: FullscreenDocument, method: () => void | Promise<void>) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      doc.removeEventListener('webkitfullscreenchange', changed)
      doc.removeEventListener('webkitfullscreenerror', failed)
    }
    const changed = () => { cleanup(); resolve() }
    const failed = () => { cleanup(); reject(new Error('Fullscreen request failed')) }
    doc.addEventListener('webkitfullscreenchange', changed)
    doc.addEventListener('webkitfullscreenerror', failed)
    try {
      method()?.then(changed, failed)
    } catch {
      failed()
    }
  })
}

function controls() {
  if (typeof document === 'undefined') return null
  const doc: FullscreenDocument = document
  const root: FullscreenRoot = doc.documentElement
  if (typeof root.requestFullscreen === 'function' && typeof doc.exitFullscreen === 'function') {
    if (doc.fullscreenEnabled === false && !doc.fullscreenElement) return null
    return {
      element: doc.fullscreenElement,
      enter: () => root.requestFullscreen(),
      exit: () => doc.exitFullscreen(),
    }
  }
  if (typeof root.webkitRequestFullscreen === 'function' && typeof doc.webkitExitFullscreen === 'function') {
    if (doc.webkitFullscreenEnabled === false && !doc.webkitFullscreenElement) return null
    const enter = root.webkitRequestFullscreen.bind(root)
    const exit = doc.webkitExitFullscreen.bind(doc)
    return {
      element: doc.webkitFullscreenElement,
      enter: () => toggleWebKit(doc, enter),
      exit: () => toggleWebKit(doc, exit),
    }
  }
  return null
}

export function readTableFullscreen(): FullscreenState {
  const api = controls()
  if (!api) return 'unsupported'
  return api.element ? 'active' : 'inactive'
}

export function subscribeTableFullscreen(onChange: () => void) {
  document.addEventListener('fullscreenchange', onChange)
  document.addEventListener('webkitfullscreenchange', onChange)
  return () => {
    document.removeEventListener('fullscreenchange', onChange)
    document.removeEventListener('webkitfullscreenchange', onChange)
  }
}

export async function toggleTableFullscreen(): Promise<void> {
  const api = controls()
  if (!api) throw new Error('Fullscreen is unavailable in this browser window.')
  try {
    await (api.element ? api.exit() : api.enter())
  } catch {
    throw new Error(api.element
      ? 'The browser could not exit fullscreen. Try its fullscreen control.'
      : 'The browser could not enter fullscreen. Open the game in its own browser tab and try again.')
  }
}

export function createTableFullscreenSession() {
  let atTable = false
  let ownsFullscreen = false
  const rootIsFullscreen = () => controls()?.element === document.documentElement
  const exitOwnedFullscreen = () => {
    if (ownsFullscreen && rootIsFullscreen()) {
      ownsFullscreen = false
      void toggleTableFullscreen().catch(() => {})
    }
  }
  return {
    enterTable() {
      atTable = true
      const unsubscribe = subscribeTableFullscreen(() => {
        if (!rootIsFullscreen()) ownsFullscreen = false
      })
      return () => {
        atTable = false
        unsubscribe()
        exitOwnedFullscreen()
      }
    },
    async toggle() {
      const entering = readTableFullscreen() === 'inactive'
      await toggleTableFullscreen()
      ownsFullscreen = entering && rootIsFullscreen()
      // The user can leave the table before the browser grants the request.
      if (!atTable) exitOwnedFullscreen()
    },
  }
}

export function useTableFullscreen(atTable: boolean) {
  const [session] = useState(createTableFullscreenSession)
  useEffect(() => {
    if (atTable) return session.enterTable()
  }, [atTable, session])
  const state = useSyncExternalStore(subscribeTableFullscreen, readTableFullscreen, () => 'unsupported')
  return { supported: state !== 'unsupported', active: state === 'active', toggle: session.toggle }
}
