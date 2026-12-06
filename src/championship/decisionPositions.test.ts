import { describe, expect, it } from 'vitest';
import { CHAMPIONSHIP_MATCHUPS } from './catalog';
import { CHAMPIONSHIP_DECISION_POSITIONS as positions, championshipDecisionSource } from './decisionPositions';
import { championshipSourceHref } from './model';

describe('championship decision position catalog', () => {
  it('identifies the evidence, uncertainty, and authored nature of every board', () => {
    expect(new Set(positions.map(p => p.id)).size).toBe(positions.length);
    for (const p of positions) {
      expect(p.provenance.kind).toBe('constructed-from-commentary');
      expect(p.provenance.unknowns.length).toBeGreaterThan(0);
      const { title, summary, source } = championshipDecisionSource(p);
      expect(title).toBe(p.provenance.chapter);
      expect(summary).toBeTruthy();
      expect(championshipSourceHref(source)).toBe(`https://www.youtube.com/watch?v=nIvqOMrVc0M&t=${source.timestampSeconds}`);
    }
    expect(positions.map(p => championshipDecisionSource(p).source.timestampSeconds)).toEqual([11311, 12979, 13752]);
    expect(() => championshipDecisionSource({ ...positions[0], provenance: { ...positions[0].provenance, chapter: 'Borrowed headline' } })).toThrow(/Missing timestamped/);
  });

  it('uses legal surface coordinates and declares only the acting seat’s hand', () => {
    for (const { board } of positions) {
      const sites = new Set(board.sites.map(s => s.tile));
      expect(sites.size).toBe(board.sites.length);
      expect([...sites].every(n => Number.isInteger(n) && n >= 1 && n <= 20)).toBe(true);
      expect(new Set(board.units.map(u => u.id)).size).toBe(board.units.length);
      for (const piece of [...Object.values(board.avatars), ...board.units]) expect(sites.has(piece.tile)).toBe(true);
      expect(Object.keys(board.hand).sort()).toEqual(['atlas', 'spellbook']);
      expect(board).not.toHaveProperty('decks');
      expect(board).not.toHaveProperty('opponentHand');
    }
  });

  it('uses cards actually submitted by Imposter for its illustrative threshold choice', () => {
    const p = positions.find(p => p.goal.kind === 'unlock-threshold')!;
    if (p.goal.kind !== 'unlock-threshold') throw new Error('Missing threshold exercise');
    const finalist = CHAMPIONSHIP_MATCHUPS.find(m => m.id === p.provenance.matchupId)!.finalists.find(f => f.deck.avatar === 'Imposter')!;
    for (const name of p.board.hand.atlas) expect(finalist.deck.atlas.map(c => c.name)).toContain(name);
    for (const name of p.board.hand.spellbook) expect(finalist.deck.spellbook.map(c => c.name)).toContain(name);
    expect(p.board.hand.spellbook).toContain(p.goal.spell);
    expect(p.goal.compatibleSites.every(name => p.board.hand.atlas.includes(name))).toBe(true);
    expect(p.goal.compatibleSites.length).toBeGreaterThan(1);
    expect(p.board.hand.atlas.length).toBeGreaterThan(p.goal.compatibleSites.length);
  });

  it('offers genuinely distinct routes and attackers instead of encoding a unique historical click', () => {
    for (const { board, goal } of positions) {
      if (goal.kind === 'survive-reply') {
        const threat = board.units.find(u => u.id === goal.threatId)!;
        expect(threat.owner).not.toBe(board.active);
        expect(threat.tapped).toBe(true);
        expect(board.avatars[board.active].life).toBe(0);
        expect(new Set(goal.safeTiles).size).toBe(2);
        for (const t of goal.safeTiles) expect(board.sites.some(s => s.tile === t)).toBe(true);
      } else if (goal.kind === 'finish-through-ward') {
        expect(board.avatars[board.active === 1 ? 2 : 1]).toMatchObject({ life: 0, ward: 1, protected: false });
        expect(new Set(goal.attackerIds).size).toBe(2);
        for (const id of goal.attackerIds) expect(board.units.find(u => u.id === id)).toMatchObject({ owner: board.active, tapped: false });
      }
    }
  });
});
