import { describe, expect, it } from 'vitest';
import { updateRematch } from './rematch';

describe('same-deck rematch consent', () => {
  it('requires both seats to accept the same finished match', () => {
    const offer = updateRematch(null, 'game-a', 'game-a', 'peer', 'offer');
    expect(offer).toEqual({ matchId: 'game-a', peerReady: true, localReady: false });
    expect(updateRematch(offer, 'game-a', 'game-a', 'local', 'offer')).toEqual({
      matchId: 'game-a', peerReady: true, localReady: true,
    });
  });

  it('honors withdrawal without changing the other seat', () => {
    const both = { matchId: 'game-a', localReady: true, peerReady: true };
    expect(updateRematch(both, 'game-a', 'game-a', 'peer', 'withdraw')).toEqual({ ...both, peerReady: false });
  });

  it('ignores stale offers and does not carry consent into another match', () => {
    const previous = { matchId: 'old', localReady: true, peerReady: true };
    expect(updateRematch(null, null, 'old', 'peer', 'offer')).toBeNull();
    expect(updateRematch(null, 'new', 'old', 'peer', 'offer')).toBeNull();
    expect(updateRematch(previous, 'new', 'new', 'local', 'offer')).toEqual({
      matchId: 'new', localReady: true, peerReady: false,
    });
  });
});
