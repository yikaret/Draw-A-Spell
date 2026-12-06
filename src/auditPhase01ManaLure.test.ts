import { describe, expect, it } from 'vitest';
import { availableMana, fight, fightAsAttack, grantWard, resolveAbaddonLure, resolveImmediateSpell, spendMana, startGameForTest, strikeDamagePlus, withModalQueueForTest, type Card, type Game, type Token } from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', life: 20, power: 1,
  });
  const g = startGameForTest({ avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.turn = 1; g.turnNumber = 3; g.phase = 'Main';
  return g;
}

function site(g: Game, x: number, y: number, controller: 1 | 2) {
  g.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Valley', controller, elements: ['Earth'], isWater: false };
}

function minion(g: Game, id: string, x: number, y: number, player: 1 | 2, other: Partial<Token> = {}): Token {
  site(g, x, y, player);
  const t: Token = { kind: 'Token', id, name: id, x, y, player, element: 'Earth', region: 'surface', power: 5,
    tapped: false, carrying: [], damage: 0, ...other };
  g.board[y][x].units.push(t);
  return t;
}

describe('Phase 1 Codex conformance: Abundance and Abaddon Succubus', () => {
  it('counts Abundance on both players’ affected sites and loses the mana immediately when it leaves', () => {
    const g = setup();
    site(g, 1, 1, 1); site(g, 1, 2, 2); site(g, 4, 2, 2);
    g.auras.push({ id: 'bonus', kind: 'Aura', name: 'Abundance', player: 1, shape: '2x2', element: 'Earth', cost: 0,
      threshold: {}, anchor: { x: 1, y: 1 }, effect: { manaBonusPerSite: 1 } });
    expect(availableMana(g, 1)).toBe(2);
    expect(availableMana(g, 2)).toBe(0);
    g.turn = 2;
    expect(availableMana(g, 2)).toBe(3);
    spendMana(g, 2, 1);
    g.auras = [];
    expect(availableMana(g, 2)).toBe(1);
  });

  it('can lure without tapping, excludes diagonals, then moves, damages and heals once', () => {
    const g = setup(); g.avatars[1].life = 16;
    const source = minion(g, 'Abaddon Succubus', 2, 2, 1, { tapped: true, summonedThisTurn: true });
    const diagonal = minion(g, 'diagonal', 1, 1, 2), edge = minion(g, 'edge', 1, 2, 2);
    expect(resolveAbaddonLure(g, 1, source.id, diagonal.id)).toBe(false);
    expect(resolveAbaddonLure(g, 1, source.id, edge.id)).toBe(true);
    expect(edge).toMatchObject({ x: 2, y: 2, damage: 2 });
    expect(source.tapped).toBe(true);
    expect(g.avatars[1].life).toBe(18);
    expect(resolveAbaddonLure(g, 1, source.id, edge.id)).toBe(false);
  });

  it('damages and heals against a same-location target even if it cannot step', () => {
    const g = setup(); g.avatars[1].life = 16;
    const source = minion(g, 'Abaddon Succubus', 2, 2, 1);
    const target = minion(g, 'stationary', 2, 2, 2, { immobile: true });
    expect(resolveAbaddonLure(g, 1, source.id, target.id)).toBe(true);
    expect(target.damage).toBe(2);
    expect(g.avatars[1].life).toBe(18);
  });

  it('does not damage or heal if an Immobile target cannot reach Abaddon', () => {
    const g = setup(); g.avatars[1].life = 16;
    const source = minion(g, 'Abaddon Succubus', 2, 2, 1);
    const target = minion(g, 'stationary', 1, 2, 2, { immobile: true });
    expect(resolveAbaddonLure(g, 1, source.id, target.id)).toBe(true);
    expect(target).toMatchObject({ x: 1, y: 2, damage: 0 });
    expect(g.avatars[1].life).toBe(16);
  });

  it('breaks an enemy Ward on targeting rather than moving or damaging the minion', () => {
    const g = setup(); g.avatars[1].life = 16;
    const source = minion(g, 'Abaddon Succubus', 2, 2, 1);
    const target = minion(g, 'warded', 1, 2, 2);
    grantWard(target);
    expect(resolveAbaddonLure(g, 1, source.id, target.id)).toBe(true);
    expect(target).not.toHaveProperty('_ward');
    expect(target).toMatchObject({ x: 1, y: 2, damage: 0 });
    expect(g.avatars[1].life).toBe(16);
  });
});

const abyssal: Extract<Card, { kind: 'Spell' }> = { id: 'assault', kind: 'Spell', name: 'Abyssal Assault',
  spellCode: 'ABYSSAL_ASSAULT', element: 'Water', cost: 0, threshold: {} };

function assignAssault(labels: string[], card: () => Promise<unknown>) {
  let i = 0;
  return withModalQueueForTest(request => {
    if (request.kind === 'confirm') { request.resolve(true); return; }
    if (request.kind !== 'single') throw new Error(`Unexpected ${request.title}`);
    const label = labels[i++];
    if (!label) { request.resolve(null); return; }
    const choice = request.options.find(option => option.label.startsWith(label));
    expect(choice).toBeDefined();
    request.resolve(choice!.value);
  }, card);
}

describe('Phase 1 Codex conformance: Abyssal Assault', () => {
  it('assigns some packets to different nearby squares in different regions after committing the Magic', async () => {
    const g = setup(); g.handSpells[1].push(abyssal);
    minion(g, 'Monster', 2, 1, 1, { power: 4, subTypes: ['Monster'] });
    const a = minion(g, 'first', 1, 1, 2);
    const b = minion(g, 'below', 3, 1, 2, { region: 'underground' });
    await assignAssault(['first', 'first', 'below'], () => resolveImmediateSpell(g, 1, abyssal));
    expect(a.damage).toBe(2);
    expect(b.damage).toBe(1);
    expect(g.handSpells[1]).not.toContain(abyssal);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ id: abyssal.id }));
  });

  it('lets Ward absorb every simultaneous packet and Panpipes amplify each unwarded packet', async () => {
    const g = setup();
    minion(g, 'Monster', 2, 1, 1, { power: 5, subTypes: ['Monster'] });
    const warded = minion(g, 'warded', 1, 1, 2);
    const plain = minion(g, 'plain', 3, 1, 2);
    grantWard(warded);
    g.artifacts.push({ id: 'panpipes', kind: 'Artifact', name: 'Panpipes of Pnom', x: 2, y: 1,
      owner: 1, player: 1, region: 'surface', carriedBy: null });
    await assignAssault(['warded', 'warded', 'warded', 'plain', 'plain'],
      () => runSpell(g, 1, abyssal, { kind: 'immediate' }));
    expect(warded.damage).toBe(0);
    expect(warded).not.toHaveProperty('_ward');
    expect(plain.damage).toBe(4);
  });
});

describe('Phase 1 Codex conformance: void power and Pikemen first strike', () => {
  it('counts empty squares and The Void, not Rubble, for Aaj-kegon Ghost Crabs and Aethermoeba', () => {
    const g = setup();
    const crab = minion(g, 'Aaj-kegon Ghost Crabs', 0, 1, 1, { power: 0 });
    const amoeba = minion(g, 'Aethermoeba', 1, 1, 1, { power: 2 });
    site(g, 2, 1, 1); site(g, 4, 1, 1);
    Object.assign(g.board[1][2].site!, { name: 'Rubble', rubble: true, controller: null, elements: [] });
    Object.assign(g.board[1][4].site!, { name: 'The Void', _voidSite: true });
    Object.assign(amoeba, { _multiTileLocations: [
      { x: 1, y: 1, region: 'surface' }, { x: 2, y: 1, region: 'surface' },
      { x: 3, y: 1, region: 'void' }, { x: 4, y: 1, region: 'void' },
    ] });
    expect(strikeDamagePlus(g, crab)).toBe(2);
    expect(strikeDamagePlus(g, amoeba)).toBe(4);
    site(g, 3, 1, 2);
    expect(strikeDamagePlus(g, crab)).toBe(1);
    expect(strikeDamagePlus(g, amoeba)).toBe(3);
  });

  it.each(['attack', 'defend', 'fight', 'silenced attack'] as const)('uses Pikemen first strike for the right combat role: %s', mode => {
    const g = setup();
    const pikes = minion(g, 'Albespine Pikemen', 2, 2, 1, { power: 3 });
    const foe = minion(g, 'Equal foe', 2, 2, 2, { power: 3 });
    if (mode === 'silenced attack') (g as any)._tempSilencedUnits = { [pikes.id]: 10 };
    if (mode === 'fight') fight(g, pikes, [foe], true);
    else if (mode === 'defend') fightAsAttack(g, foe, [pikes], true);
    else fightAsAttack(g, pikes, [foe], true);
    expect(g.board[2][2].units).not.toContain(foe);
    expect(g.board[2][2].units.includes(pikes)).toBe(mode === 'attack');
  });
});
