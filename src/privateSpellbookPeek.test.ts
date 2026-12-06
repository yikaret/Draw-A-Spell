import { describe, expect, it, vi } from 'vitest';
import {
  applyRemoteSpellbookPeek, canLookAtSpellbookTop, inspectMerlinTop, lookAtSpellbookTop,
  redactHiddenCardZones, startGameForTest, withLiveGameProviderForTest,
  withModalQueueForTest, withSpellbookPeekBridgeForTest, type Card, type Game, type PlayerId, type Token,
} from './App';
import type { MpSession, RemoteModalWire } from './net/mpTypes';
import { acceptsPrivateSpellbookPreview, privateSpellbookRoute } from './net/privateSpellbookPeek';

const avatar: Extract<Card, { kind: 'Avatar' }> = {
  id: 'test-avatar', name: 'Sorcerer', kind: 'Avatar', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
};
const spell = (owner: PlayerId, name: string): Card => ({
  kind: 'Spell', id: 'hidden-face-test-' + owner, name, image: '/assets/cards/' + owner + '.webp', cost: 2, threshold: {}, element: 'Air',
});
const game = (): Game => {
  const state = startGameForTest({
    avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  state.phase = 'Start';
  state.turn = 1;
  state.turnNumber = 9;
  Object.assign(state, { _gmMode: undefined });
  for (const [y, row] of state.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, isWater: false, elements: ['Earth'] };
  }
  state.decks[1].spellbook = [spell(1, 'Seat one secret')];
  state.decks[2].spellbook = [spell(2, 'Seat two secret')];
  return state;
};
function placeMerlin(state: Game, player: PlayerId): Token {
  const { x, y } = state.avatars[player];
  const token: Token = { kind: 'Token', id: 'Merlin-' + player, name: 'Merlin', x, y, region: 'surface',
    player, element: 'Air', power: 3, damage: 0, tapped: true, carrying: [], spellcaster: true };
  state.board[y][x].units.push(token);
  return token;
}
const session = (role: MpSession['role'] = 'host'): MpSession => ({
  role, status: 'inGame', peerConnected: true, room: 'PEEK', wsUrl: '', localPid: role === 'host' ? 1 : 2, peerPid: role === 'host' ? 2 : 1,
});
const mockBridge = (s = session()) => ({
  session: s, send: vi.fn(), requestRemoteModal: vi.fn(async (_req: RemoteModalWire, _retry?: boolean) => 'spellbook:closed' as string | null),
});
const withoutGeometryCache = ({ _multiTileIndex: _ignored, ...state }: Game & { _multiTileIndex?: unknown }) => state;

describe('private Spellbook peek', () => {
  it('shows the host their own card face without drawing, tapping, logging or sending it', async () => {
    const state = game();
    const merlin = placeMerlin(state, 1);
    const bridge = mockBridge();
    const before = structuredClone(state);
    const receive = vi.fn();
    await withSpellbookPeekBridgeForTest(bridge, () => withModalQueueForTest(request => {
      receive(request);
      if (request.kind === 'confirm') request.resolve(false);
    }, () => inspectMerlinTop(state, 1, merlin.id)));
    expect(receive).toHaveBeenCalledWith(expect.objectContaining({ pid: 1, kind: 'confirm',
      privateSpellbookCard: { name: 'Seat one secret', image: '/assets/cards/1.webp', turnPid: 1, turnNumber: 9 } }));
    expect(bridge.requestRemoteModal).not.toHaveBeenCalled();
    expect(bridge.send).not.toHaveBeenCalled();
    expect(withoutGeometryCache(state)).toEqual(withoutGeometryCache(before));
  });

  it('checks the authoritative live turn and sends only the guest’s face to its private modal', async () => {
    const state = game();
    placeMerlin(state, 1);
    const live = structuredClone(state);
    live.turn = 2;
    live.turnNumber += 1;
    placeMerlin(live, 2);
    const bridge = mockBridge();
    const local = vi.fn();
    const before = structuredClone(live);
    await withLiveGameProviderForTest(live, () => withSpellbookPeekBridgeForTest(bridge, () => withModalQueueForTest(local, async () => {
      expect(await applyRemoteSpellbookPeek(state, bridge.session, 9)).toBe(false);
      expect(await applyRemoteSpellbookPeek(state, bridge.session, 10)).toBe(true);
    })));
    expect(local).not.toHaveBeenCalled();
    expect(bridge.send).not.toHaveBeenCalled();
    expect(bridge.requestRemoteModal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ pid: 2, kind: 'alert',
      privateSpellbookCard: { name: 'Seat two secret', image: '/assets/cards/2.webp', turnPid: 2, turnNumber: 10 } }));
    expect(JSON.stringify(bridge.requestRemoteModal.mock.calls)).not.toContain('Seat one secret');
    expect(withoutGeometryCache(live)).toEqual(withoutGeometryCache(before));
    for (const viewer of [2, null] as const) {
      const snapshot = structuredClone(live);
      redactHiddenCardZones(snapshot, viewer);
      expect(JSON.stringify(snapshot)).not.toMatch(/Seat (?:one|two) secret|\/assets\/cards\/[12]\.webp|privateSpellbookCard/);
    }
  });

  it('denies an opponent, spectator, disconnected guest, or unqualified active seat without exposing a face', async () => {
    const state = game();
    placeMerlin(state, 1);
    const local = vi.fn();
    const bridge = mockBridge();
    await withSpellbookPeekBridgeForTest(bridge, () => withModalQueueForTest(local, async () => {
      expect(await applyRemoteSpellbookPeek(state, bridge.session, state.turnNumber)).toBe(false);
      state.turn = 2;
      expect(await applyRemoteSpellbookPeek(state, bridge.session, state.turnNumber)).toBe(false);
      placeMerlin(state, 2);
      expect(await applyRemoteSpellbookPeek(state, session('spectator'), state.turnNumber)).toBe(false);
      bridge.session.peerConnected = false;
      expect(await applyRemoteSpellbookPeek(state, bridge.session, state.turnNumber)).toBe(false);
      expect(await lookAtSpellbookTop(state, 2)).toBe(false);
    }));
    expect(bridge.requestRemoteModal).not.toHaveBeenCalled();
    expect(local).not.toHaveBeenCalled();
  });

  it('does not fall back to a local reveal while a private online modal is interrupted', async () => {
    const state = game();
    state.turn = 2;
    placeMerlin(state, 2);
    const bridge = mockBridge();
    bridge.requestRemoteModal.mockResolvedValueOnce(null);
    const local = vi.fn();
    await withModalQueueForTest(local, async () => {
      expect(await withSpellbookPeekBridgeForTest(bridge, () => lookAtSpellbookTop(state, 2))).toBe(false);
      expect(await withSpellbookPeekBridgeForTest(null, () => lookAtSpellbookTop(state, 2), bridge.session)).toBe(false);
      expect(await withSpellbookPeekBridgeForTest(null, () => lookAtSpellbookTop(state, 2), session('spectator'))).toBe(false);
    });
    expect(bridge.requestRemoteModal).toHaveBeenCalledOnce();
    expect(local).not.toHaveBeenCalled();
  });

  it('suppresses the shortcut while paused, during Mulligan, or with an empty Spellbook', async () => {
    const state = game();
    placeMerlin(state, 1);
    placeMerlin(state, 2);
    expect(canLookAtSpellbookTop(state, 2)).toBe(false);
    expect(canLookAtSpellbookTop(state, 1)).toBe(true);
    const bridge = mockBridge();
    Object.assign(state, { _gmMode: { enabled: true, rulesActive: false }, phase: 'Main', turn: 2 });
    await withSpellbookPeekBridgeForTest(bridge, async () => expect(await applyRemoteSpellbookPeek(state, bridge.session, 9)).toBe(false));
    Object.assign(state, { _gmMode: { enabled: false }, phase: 'Mulligan', turn: 1 });
    expect(canLookAtSpellbookTop(state, 1)).toBe(false);
    state.phase = 'Main';
    state.decks[1].spellbook = [];
    expect(canLookAtSpellbookTop(state, 1)).toBe(false);
  });

  it('only a matching guest view in the correct live turn accepts a private preview', () => {
    const req: RemoteModalWire = { id: 'preview', pid: 2, kind: 'alert', title: 'Peek',
      privateSpellbookCard: { name: 'Seat two secret', turnPid: 2, turnNumber: 9 } };
    const live = { turn: 2, turnNumber: 9 } as const;
    expect(acceptsPrivateSpellbookPreview(session('join'), req, live, 2)).toBe(true);
    expect(acceptsPrivateSpellbookPreview(session('spectator'), req, live, 2)).toBe(false);
    expect(acceptsPrivateSpellbookPreview(session('host'), req, live, 2)).toBe(false);
    expect(acceptsPrivateSpellbookPreview(session('join'), { ...req, pid: 1 }, live, 2)).toBe(false);
    expect(acceptsPrivateSpellbookPreview(session('join'), req, { ...live, turnNumber: 10 }, 2)).toBe(false);
    expect(acceptsPrivateSpellbookPreview(session('join'), req, live, 1)).toBe(false);
    expect(acceptsPrivateSpellbookPreview(session('join'), req, null, null)).toBe(false);
    expect(privateSpellbookRoute({ ...session(), peerConnected: false }, 2)).toBe('denied');
  });
});
