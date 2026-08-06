import { describe, expect, it } from 'vitest'
import type { MpSession } from './net/mpTypes'
import {
  createInGameChatPreview,
  shouldAnnounceNewGameDeparture,
} from './multiplayerNotifications'

function session(overrides: Partial<MpSession> = {}): MpSession {
  return {
    role: 'host',
    wsUrl: 'wss://example.test/ws',
    room: 'ARCANE',
    localPid: 1,
    peerPid: 2,
    status: 'inGame',
    peerConnected: true,
    ...overrides,
  }
}

describe('multiplayer notifications', () => {
  it('announces intentional new-game departures for either player seat', () => {
    expect(shouldAnnounceNewGameDeparture(session({ role: 'host' }))).toBe(true)
    expect(shouldAnnounceNewGameDeparture(session({ role: 'join' }))).toBe(true)
  })

  it('does not announce from a spectator or outside a live match', () => {
    expect(shouldAnnounceNewGameDeparture(session({ role: 'spectator' }))).toBe(false)
    expect(shouldAnnounceNewGameDeparture(session({ status: 'lobby' }))).toBe(false)
    expect(shouldAnnounceNewGameDeparture(null)).toBe(false)
  })

  it('builds a compact, normalized chat preview', () => {
    expect(createInGameChatPreview(' arcane ', '  Morgana  ', '  Your move.  ', 42, 'notice')).toEqual({
      id: 'chat-preview-42-notice',
      room: 'ARCANE',
      handle: 'Morgana',
      text: 'Your move.',
    })
  })
})
