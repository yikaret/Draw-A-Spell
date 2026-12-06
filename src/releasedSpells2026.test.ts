import { describe, expect, it } from 'vitest';
import { resolveAshOfEffort, resolveReleasedDrawSpell, startGameForTest, type Card, type Game } from './App';
import { getSpellAbility } from './abilities/spells';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1 });
  const decks: Game['decks'] = {
    1: { atlas: Array.from({ length: 5 }, (_, i) => ({ id: `site-${i}`, kind: 'Site', name: `Site ${i}`, elements: ['Fire'] } as Card)),
      spellbook: Array.from({ length: 5 }, (_, i) => ({ id: `spell-${i}`, kind: 'Spell', name: `Spell ${i}`, spellCode: 'ZAP', element: 'Air', cost: 1 } as Card)) },
    2: { atlas: [], spellbook: [] },
  };
  const g = startGameForTest({ avatars: { 1: { card: avatar('a') }, 2: { card: avatar('b') } }, decks });
  g.decks = decks;
  return g;
}

describe('released draw spells', () => {
  it('Chart and Research draw only their respective piles in top-card order', () => {
    const g = setup();
    resolveReleasedDrawSpell(g, 1, 'Chart');
    expect(g.handAtlas[1].map(c => c.id)).toEqual(['site-0', 'site-1']);
    expect(g.handSpells[1]).toHaveLength(0);
    resolveReleasedDrawSpell(g, 1, 'Research');
    expect(g.handSpells[1].map(c => c.id)).toEqual(['spell-0', 'spell-1']);
    expect(g.decks[1].atlas).toHaveLength(3);
    expect(getSpellAbility('CHART')?.targeting).toBe('none');
    expect(getSpellAbility('RESEARCH')?.targeting).toBe('none');
  });
  it('Research obeys Garden of Eden’s spell-draw replacement', () => {
    const g = setup();
    g.board[0][0].site = { id: 'eden', type: 'Site', name: 'Garden of Eden', controller: 2, elements: ['Water'], isWater: true };
    resolveReleasedDrawSpell(g, 1, 'Research');
    expect(g.handSpells[1]).toHaveLength(1);
  });
  it('Ash sacrifices an allied site without creating an intermediate void or moving its occupants', () => {
    const g = setup(); const av = g.avatars[1];
    g.board[av.y][av.x].site = { id: 'sacrifice', type: 'Site', name: 'Wasteland', controller: 1, elements: ['Fire'], isWater: false };
    expect(resolveAshOfEffort(g, 1, av.x, av.y)).toBe(true);
    expect(g.board[av.y][av.x].site?.rubble).toBe(true);
    expect(g.board[av.y][av.x].site?.controller).toBeNull();
    expect(g.board[av.y][av.x].units).toContain(av);
    expect(av.region).toBe('surface');
    expect(g.handAtlas[1].map(c => c.id)).toEqual(['site-0', 'site-1', 'site-2']);
  });
  it('Ash rejects enemies, Rubble and void without drawing', () => {
    for (const mode of ['enemy', 'rubble', 'void']) {
      const g = setup();
      g.board[0][0].site = mode === 'void' ? null : { id: mode, type: 'Site', name: mode, controller: mode === 'enemy' ? 2 : 1, elements: [], isWater: false, rubble: mode === 'rubble' };
      expect(resolveAshOfEffort(g, 1, 0, 0), mode).toBe(false);
      expect(g.handAtlas[1]).toHaveLength(0);
    }
  });
  it('sacrifice overrides Bedrock destruction prevention and does not target Ward', () => {
    const g = setup();
    g.board[0][0].site = { id: 'bedrock', type: 'Site', name: 'Bedrock', controller: 1, elements: [], isWater: false, text: "Can't be modified. Can't be destroyed." };
    (g.board[0][0].site as any)._ward = 1;
    expect(resolveAshOfEffort(g, 1, 0, 0)).toBe(true);
    expect(g.board[0][0].site?.rubble).toBe(true);
    expect(g.handAtlas[1]).toHaveLength(3);
    expect((g.board[0][0].site as any)._ward).toBeUndefined();
    expect(g.cemetery[1].map(c => c.name)).toContain('Bedrock');
  });
  it('sacrificed concealed Traps do not retain a usable Trap ability on Rubble', () => {
    const g = setup();
    g.board[0][0].site = { id: 'trap', type: 'Site', name: 'Wasteland', controller: 1, elements: ['Fire'], trap: {
      faceDown: true, cost: 1, draftName: 'Wasteland', card: { id: 'real-trap', kind: 'Site', name: 'Sulfur Vents', elements: ['Fire'] },
    } } as any;
    expect(resolveAshOfEffort(g, 1, 0, 0)).toBe(true);
    expect(g.board[0][0].site?.trap).toBeUndefined();
    expect(g.cemetery[1].map(c => c.id)).toContain('real-trap');
  });
  it('returns the actual sacrificed card to its owner’s cemetery, leaving a separate Rubble token', () => {
    const g = setup();
    const original: Card = { id: 'original-card', kind: 'Site', name: 'Wasteland', elements: ['Fire'] };
    g.board[0][0].site = { id: 'realm-site', type: 'Site', name: original.name, controller: 1, elements: ['Fire'], isWater: false };
    Object.assign(g.board[0][0].site!, { _srcCard: original, _ownerPid: 2, _ward: 1 });
    expect(resolveAshOfEffort(g, 1, 0, 0)).toBe(true);
    expect(g.cemetery[2]).toContain(original);
    expect(g.cemetery[1]).not.toContain(original);
    expect(g.board[0][0].site?.id).not.toBe('realm-site');
    expect((g.board[0][0].site as any)._srcCard?.name).not.toBe('Wasteland');
  });
});
