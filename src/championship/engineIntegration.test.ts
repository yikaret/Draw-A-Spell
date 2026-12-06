import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mapRowToCard, normalizePoolRows, startGameWithConfig, type Card } from '../App';
import { CHAMPIONSHIP_MATCHUPS } from './catalog';
import { createChampionshipLaunch } from './model';

const raw = JSON.parse(readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8'));
const pool = normalizePoolRows(raw).map(mapRowToCard).filter((card): card is Card => card != null);

describe('championship real-engine launch', () => {
  it('resolves both exact official finalist lists against the actual bundled card pool', () => {
    const prepared = createChampionshipLaunch({ matchup: CHAMPIONSHIP_MATCHUPS[0], cardPool: pool, mode: 'watch', openingSeed: 0 });
    expect(prepared.ok, !prepared.ok ? prepared.errors.join('\n') : '').toBe(true);
    if (!prepared.ok) return;
    expect(prepared.request.setup.decks[1].collection).toHaveLength(10);
    expect(prepared.request.setup.decks[1].collection?.every(card => card.kind === 'Avatar')).toBe(true);
    expect(prepared.request.setup.decks[1].atlas).toHaveLength(30);
    expect(prepared.request.setup.decks[2].spellbook).toHaveLength(60);
  });
  it('starts Watch mode with both seats automated before mulligans, never waiting for a human', () => {
    const prepared = createChampionshipLaunch({ matchup: CHAMPIONSHIP_MATCHUPS[0], cardPool: pool, mode: 'watch', openingSeed: 17 });
    if (!prepared.ok) throw new Error(prepared.errors.join('\n'));
    const game = startGameWithConfig(prepared.request.setup, 'cpu', { shuffleDecks: false, cpuPlayers: [1, 2] });
    expect((game as any)._cpuPlayerIds).toEqual([1, 2]);
    expect((game as any)._pendingMulligan).toBeUndefined();
    expect(game.phase).not.toBe('Mulligan');
    expect(game.mulliganUsed).toEqual({ 1: true, 2: true });
  });
  it('preserves seeded opening order in play mode and keeps the human mulligan', () => {
    const make = () => {
      const prepared = createChampionshipLaunch({ matchup: CHAMPIONSHIP_MATCHUPS[0], cardPool: pool, mode: 'play', openingSeed: 93 });
      if (!prepared.ok) throw new Error(prepared.errors.join('\n'));
      return startGameWithConfig(prepared.request.setup, 'cpu', { shuffleDecks: false, cpuPlayers: [2] });
    };
    const first = make(), second = make();
    expect(first.handAtlas[1].map(card => card.name)).toEqual(second.handAtlas[1].map(card => card.name));
    expect(first.handSpells[1].map(card => card.name)).toEqual(second.handSpells[1].map(card => card.name));
    expect((first as any)._pendingMulligan?.pid).toBe(1);
    expect(first.handAtlas[1]).toHaveLength(3);
    expect(first.handSpells[1]).toHaveLength(3);
  });
});
