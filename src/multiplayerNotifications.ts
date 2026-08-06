import type { MpSession } from './net/mpTypes'

export type InGameChatPreview = {
  id: string
  room: string
  handle: string
  text: string
}

export function shouldAnnounceNewGameDeparture(session: MpSession | null): boolean {
  return !!session && session.status === 'inGame' && session.role !== 'spectator'
}

export function createInGameChatPreview(
  room: string,
  handle: string,
  text: string,
  timestamp = Date.now(),
  nonce = Math.random().toString(36).slice(2, 8),
): InGameChatPreview {
  return {
    id: `chat-preview-${timestamp}-${nonce}`,
    room: room.trim().toUpperCase(),
    handle: handle.trim().slice(0, 24) || 'Player',
    text: text.trim().slice(0, 600),
  }
}
