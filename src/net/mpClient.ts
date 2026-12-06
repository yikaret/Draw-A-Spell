import type { MpMessage, MpPlayerSetupWire, MpRole } from './mpTypes'

export type MpClient = {
  ws: WebSocket
  send: (msg: MpMessage | any) => void
  close: () => void
}

export function safeJsonParse(data: unknown): any | null {
  try {
    if (typeof data === 'string') return JSON.parse(data)

    if (data instanceof ArrayBuffer) {
      const text = new TextDecoder('utf-8').decode(new Uint8Array(data))
      return JSON.parse(text)
    }

    // Some browsers deliver Blob frames; the app primarily uses text frames.
    return null
  } catch {
    return null
  }
}

export function setupForPeer(setup: MpPlayerSetupWire, role: Exclude<MpRole, 'spectator'>): MpPlayerSetupWire {
  if (role === 'join') return setup

  // The host builds both decks. The guest only needs the host's lobby details.
  const { avatarName, dragonlordSetAsideName, supportsRematch, handle, userId } = setup
  return { avatarName, dragonlordSetAsideName, supportsRematch, handle, userId, atlasNames: [], spellNames: [] }
}

// MANUAL GUIDE: The browser's connection wrapper sends and receives JSON.
// Room setup, message handling, and game decisions belong to the callers.
export function connectMp(
  url: string,
  handlers: {
    onOpen?: () => void
    onMessage?: (msg: any) => void
    onClose?: () => void
    onError?: () => void
  } = {},
): MpClient {
  const ws = new WebSocket(url)

  const send = (msg: MpMessage | any) => {
    if (ws.readyState !== ws.OPEN) return
    try {
      ws.send(JSON.stringify(msg))
    } catch {
      // ignore
    }
  }

  ws.onopen = () => handlers.onOpen?.()
  ws.onmessage = (evt) => {
    const parsed = safeJsonParse((evt as MessageEvent).data)
    if (parsed) handlers.onMessage?.(parsed)
  }
  ws.onclose = () => handlers.onClose?.()
  ws.onerror = () => handlers.onError?.()

  return { ws, send, close: () => ws.close() }
}
