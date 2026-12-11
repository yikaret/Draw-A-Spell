import { describe, expect, it, vi } from 'vitest';
import {
  applyFloodplainFlood, availableMana, beginCastFromHand, damageUnit, endTurnForTest, grantWard,
  handleUnitSummoned, isSiteWater, moveUnitTo, resolvePendingPlayOnCell, runPlacedSiteGenesisForTest,
  startGameForTest, strikeDamagePlus, threshold, wardCount, withModalQueueForTest, withSimultaneousDamage,
  type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
});
const magic = (name: string): Extract<Card, { kind: 'Spell' }> => ({
  id: `spell-${name}`, kind: 'Spell', name, cost: 1, element: 'Fire', threshold: {},
});
const minionCard = (name: string): Extract<Card, { kind: 'Unit' }> => ({
  id: `card-${name}`, kind: 'Unit', name, element: 'Earth', power: 10, threshold: {}, cost: 3,
  spellcaster: undefined,
});
function setup(): Game {
  const game = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  game.phase = 'Main';
  game.turn = 1;
  game.turnNumber = 3;
  game.firstTurnSiteLock = { 1: false, 2: false };
  for (const [y, row] of game.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { type: 'Site', id: `site-${x}-${y}`, name: 'Valley', isWater: false, controller: 1, elements: ['Earth'] };
  }
  return game;
}
function add(g: Game, name: string, x: number, y: number, opts: Partial<Token> = {}) {
  const unit: Token = {
    id: name, name, player: 1, kind: 'Token', element: 'Earth', x, y, region: 'surface',
    tapped: false, carrying: [], damage: 0, power: 15, ...opts,
  };
  g.board[y][x].units.push(unit);
  return unit;
}
function relocateAvatar(g: Game, pid: 1 | 2, x: number, y: number) {
  const av = g.avatars[pid];
  g.board[av.y][av.x].units = g.board[av.y][av.x].units.filter(u => u !== av);
  Object.assign(av, { x, y });
  g.board[y][x].units.push(av);
  return av;
}
function sword(g: Game, bearer: Token, id: string) {
  const artifact: Artifact = { id, name: 'Flaming Sword', kind: 'Artifact', owner: bearer.player, player: bearer.player,
    x: bearer.x, y: bearer.y, region: bearer.region, carriedBy: bearer.id };
  g.artifacts.push(artifact);
  bearer.carrying.push(id);
}
async function aura(g: Game, name: 'Flood' | 'Drought') {
  const card: Extract<Card, { kind: 'AuraCard' }> = { id: `aura-${name}`, kind: 'AuraCard', name,
    element: 'Water', cost: 1, threshold: {}, effect: name === 'Flood' ? { flood: true } : { drought: true } };
  g.handSpells[1].push(card);
  await withModalQueueForTest(req => {
    if (req.kind === 'confirm') req.resolve(true);
  }, async () => {
    await beginCastFromHand(g, 1, card.id);
    await resolvePendingPlayOnCell(g, 1, 1);
  });
  expect(g.auras.some(a => a.name === name)).toBe(true);
}

describe('Phase 4 fire, water, and Genesis rules', () => {
  it('counts Finwife as an ongoing source in the same region and does not store turn mana', () => {
    const g = setup(), wife = add(g, 'Finwife', 1, 1);
    const opposingAvatar = relocateAvatar(g, 2, 3, 1);
    const base = availableMana(g, 1);
    expect(moveUnitTo(g, opposingAvatar, 2, 1, 'surface')).toBe(true);
    expect(availableMana(g, 1)).toBe(base + 2);
    (g as any)._tempSilencedUnits = { [wife.id]: g.turnNumber };
    expect(availableMana(g, 1)).toBe(base);
    delete (g as any)._tempSilencedUnits;
    expect(moveUnitTo(g, opposingAvatar, 3, 1, 'surface')).toBe(true);
    expect(availableMana(g, 1)).toBe(base);
  });

  it('gives Fields of Camlann choices to the non-active player first and kills instead of damaging', async () => {
    const g = setup();
    Object.assign(g.board[1][1].site!, { name: 'Fields of Camlann', elements: ['Fire'] });
    g.board[1][2].site!.elements = ['Fire']; g.board[1][3].site!.elements = ['Fire'];
    const keptTwo = add(g, 'Chosen enemy', 1, 0, { player: 2 });
    const keptOne = add(g, 'Chosen ally', 2, 0);
    const turtle = add(g, 'Tufted Turtles', 3, 0, { player: 2 });
    const warded = add(g, 'Warded ally', 3, 1);
    grantWard(warded, 1, g);
    const order: Array<number | undefined> = [];
    await withModalQueueForTest(req => {
      if (req.kind === 'single' && req.title === 'Fields of Camlann') {
        order.push(req.pid);
        req.resolve(req.pid === 2 ? keptTwo.id : keptOne.id);
      }
    }, async () => {
      runPlacedSiteGenesisForTest(g, 1, 1, 1, { id: 'fields', kind: 'Site', name: 'Fields of Camlann',
        elements: ['Fire'], text: '(F)(F)(F) – Genesis → Each player chooses one of their minions. Kill the rest.' });
      await vi.waitFor(() => expect(g.board[0][3].units).not.toContain(turtle));
    });
    expect(order).toEqual([2, 1]);
    expect(g.board[0][1].units).toContain(keptTwo);
    expect(g.board[0][2].units).toContain(keptOne);
    expect(g.board[1][3].units).toContain(warded);
    expect(warded).not.toHaveProperty('_ward');
  });

  it('Flagellant heals once per actual damage event but not through Ward or Silence', () => {
    const g = setup(), flagellant = add(g, 'Flagellant', 0, 0);
    g.avatars[1].life = 11;
    grantWard(flagellant, 1, g);
    damageUnit(g, flagellant, 3);
    expect(g.avatars[1].life).toBe(11);
    damageUnit(g, flagellant, 2);
    expect(g.avatars[1].life).toBe(12);
    (g as any)._tempSilencedUnits = { [flagellant.id]: g.turnNumber };
    damageUnit(g, flagellant, 1);
    expect(g.avatars[1].life).toBe(12);
  });

  it('Flayer damages its own square and Avatars but not a unit in another region', () => {
    const g = setup(), flayer = add(g, 'Flayer', 1, 1);
    const same = add(g, 'Same location ally', 1, 1);
    const buried = add(g, 'Buried enemy', 1, 1, { player: 2, region: 'underground', burrowing: true });
    const diagonal = add(g, 'Other nearby enemy', 0, 0, { player: 2 });
    const av = relocateAvatar(g, 2, 2, 1);
    handleUnitSummoned(g, 1, flayer, minionCard('Flayer'));
    expect([same.damage, buried.damage, diagonal.damage, flayer.damage, av.life]).toEqual([1, 0, 1, 0, 19]);
  });

  it.each([[['Flood', 'Drought'], false], [['Drought', 'Flood'], true]] as const)(
    'the later aura controls water terrain and threshold (%s)', async (order, water) => {
      const g = setup();
      for (const name of order) await aura(g, name);
      expect(isSiteWater(g, g.board[1][1].site, 1, 1)).toBe(water);
      expect(threshold(g, 1).Water ?? 0).toBe(water ? 4 : 0);
    },
  );

  it('later Floodplain beats Drought until the End Phase, when Drought returns', async () => {
    const g = setup();
    g.board[0][1].site!.name = 'Floodplain';
    await aura(g, 'Drought');
    const target = g.board[1][1].site!;
    expect(isSiteWater(g, target, 1, 1)).toBe(false);
    expect(applyFloodplainFlood(g, 1, { x: 1, y: 0 }, { x: 1, y: 1 })).toBe(true);
    expect(isSiteWater(g, target, 1, 1)).toBe(true);
    expect(threshold(g, 1).Water).toBe(1);
    endTurnForTest(g);
    await vi.waitFor(() => expect(isSiteWater(g, target, 1, 1)).toBe(false));
  });

  it('Flame Strike uses the chosen caster and the exact rotated grid', async () => {
    const g = setup();
    const caster = add(g, 'Spellcaster', 1, 2, { spellcaster: true });
    const close = add(g, 'Center', 1, 1);
    const flank = add(g, 'Second-row flank', 2, 0);
    const unaffected = add(g, 'First-row flank', 2, 1);
    const crossRegion = add(g, 'Buried', 1, 1, { region: 'underground', burrowing: true });
    await withModalQueueForTest(req => { if (req.kind === 'single') req.resolve('N'); }, () =>
      runSpell(g, 1, magic('Flame Strike'), { kind: 'immediate', casterId: caster.id }));
    expect([close.damage, flank.damage, unaffected.damage, crossRegion.damage]).toEqual([3, 1, 0, 0]);
  });

  it('an allied non-Spellcaster Beast can cast the proper Firebreathing grid', async () => {
    const g = setup(), beast = add(g, 'Beast caster', 1, 2, { subTypes: ['Beast'] });
    const primary = add(g, 'Center', 2, 2);
    const flank = add(g, 'Side', 2, 3);
    const reach = add(g, 'Second forward', 3, 2);
    const third = add(g, 'Third forward', 4, 2);
    const card = magic('Firebreathing'); g.handSpells[1].push(card);
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') req.resolve(true);
      else if (req.kind === 'single') req.resolve(req.title === 'Select Spellcaster'
        ? req.options.find(opt => opt.label.includes(beast.name))?.value
        : 'E');
    }, () => beginCastFromHand(g, 1, card.id));
    expect([primary.damage, flank.damage, reach.damage, third.damage]).toEqual([4, 1, 1, 0]);
    expect(g.cemetery[1]).toContainEqual(card);
  });

  it('reflects Flame Wave from either edge and hits only surface locations in its printed bands', async () => {
    const g = setup();
    const row = [0, 1, 2, 3, 4].map(x => add(g, `Row ${x}`, x, 1));
    const otherRow = add(g, 'Edge above', 4, 0);
    const below = add(g, 'Buried', 4, 1, { region: 'underground', burrowing: true });
    expect(await runSpell(g, 1, magic('Flame Wave'), { kind: 'click', x: 2, y: 0 })).toBe(false);
    expect(await runSpell(g, 1, magic('Flame Wave'), { kind: 'click', x: 4, y: 0 })).toBe(true);
    expect(row.map(u => u.damage)).toEqual([0, 1, 3, 5, 7]);
    expect([otherRow.damage, below.damage]).toEqual([7, 0]);
  });

  it('resolves each Firebolts hit before the next, without granting the caster’s Lethal', async () => {
    const g = setup();
    const caster = add(g, 'Caster', 0, 1, { spellcaster: true, lethal: true });
    const first = add(g, 'Fragile', 1, 1, { player: 2, power: 1 });
    const second = add(g, 'Tough', 2, 1, { player: 2, power: 10 });
    await withModalQueueForTest(req => { if (req.kind === 'single') req.resolve('E'); }, () =>
      runSpell(g, 1, magic('Firebolts'), { kind: 'immediate', casterId: caster.id }));
    expect(g.board[1][1].units).not.toContain(first);
    expect(second.damage).toBe(2);
    expect(g.board[1][2].units).toContain(second);
  });

  it.each([true, false])('Fire Harpoons targets submerged minions and draws even through enemy Ward (%s)', async warded => {
    const g = setup();
    const caster = add(g, 'Caster', 0, 1, { spellcaster: true });
    Object.assign(g.board[1][1].site!, { isWater: true, elements: ['Water'] });
    const target = add(g, 'Submerged target', 1, 1, { player: 2, region: 'underwater', submerge: true });
    if (warded) grantWard(target, 1, g);
    g.decks[1].spellbook.push(magic('Drawn'));
    await withModalQueueForTest(req => { if (req.kind === 'single') req.resolve(0); }, () =>
      runSpell(g, 1, magic('Fire Harpoons!'), { kind: 'click', x: 1, y: 1, casterId: caster.id }));
    expect([target.damage, target.x, target.region]).toEqual(warded ? [0, 1, 'underwater'] : [1, 0, 'surface']);
    expect(g.handSpells[1][0]?.name).toBe('Drawn');
  });

  it('each Flaming Sword grants power and deals a non-strike splash only after striking an enemy', () => {
    const g = setup(), bearer = add(g, 'Bearer', 1, 1, { power: 2 });
    const ally = add(g, 'Friendly target', 2, 1);
    const primary = add(g, 'Enemy target', 2, 1, { player: 2 });
    const other = add(g, 'Enemy bystander', 2, 1, { player: 2 });
    sword(g, bearer, 'left'); sword(g, bearer, 'right');
    expect(strikeDamagePlus(g, bearer)).toBe(4);
    damageUnit(g, ally, 2, { sourceUnit: bearer, isRangedStrike: false, isDamage: true });
    expect(other.damage).toBe(0);
    damageUnit(g, primary, 2, { sourceUnit: bearer, isRangedStrike: false, isDamage: true });
    expect([ally.damage, primary.damage, other.damage]).toEqual([2, 2, 4]);
    expect(g.log.some(line => line.includes('strike damage to Enemy bystander'))).toBe(false);
  });

  it.each(['minion', 'Avatar'] as const)('Flaming Sword splashes the modified strike despite Ward on the struck %s', async kind => {
    const g = setup(), bearer = add(g, 'Bearer', 1, 1, { power: 2 });
    const primary = kind === 'Avatar' ? relocateAvatar(g, 2, 2, 1) : add(g, 'Enemy target', 2, 1, { player: 2 });
    const other = add(g, 'Enemy bystander', 2, 1, { player: 2 });
    const wardedOther = add(g, 'Warded bystander', 2, 1, { player: 2 });
    const ally = add(g, 'Friendly bystander', 2, 1);
    const below = add(g, 'Underground bystander', 2, 1, { player: 2, region: 'underground' });
    sword(g, bearer, 'sword');
    grantWard(primary, 1, g);
    grantWard(wardedOther, 1, g);
    expect(await runSpell(g, 1, magic('Critical Strike'), { kind: 'immediate' })).toBe(true);

    damageUnit(g, primary, strikeDamagePlus(g, bearer), { sourceUnit: bearer, isRangedStrike: kind === 'Avatar' });

    expect(wardCount(primary)).toBe(0);
    expect(primary.kind === 'Avatar' ? primary.life : primary.damage).toBe(kind === 'Avatar' ? 20 : 0);
    expect(other.damage).toBe(6);
    expect(wardCount(wardedOther)).toBe(0);
    expect([wardedOther.damage, ally.damage, below.damage]).toEqual([0, 0, 0]);
    expect(g.log.some(line => line.includes('strike damage to Enemy bystander'))).toBe(false);
  });

  it('Flaming Sword still splashes a simultaneous strike absorbed by an already-broken Ward', () => {
    const g = setup();
    const bearer = add(g, 'Sword bearer', 1, 1, { power: 2 });
    const coDefender = add(g, 'Other defender', 1, 1, { power: 2 });
    const primary = add(g, 'Warded attacker', 2, 1, { player: 2 });
    const other = add(g, 'Enemy bystander', 2, 1, { player: 2 });
    sword(g, bearer, 'sword');
    grantWard(primary, 1, g);
    const simultaneousWardBreaks = new Set<string>();
    withSimultaneousDamage(g, () => {
      damageUnit(g, primary, 2, { sourceUnit: coDefender, isRangedStrike: false, simultaneousWardBreaks });
      damageUnit(g, primary, strikeDamagePlus(g, bearer), { sourceUnit: bearer, isRangedStrike: false, simultaneousWardBreaks });
    });
    expect([wardCount(primary), primary.damage, other.damage]).toEqual([0, 0, 3]);

    damageUnit(g, primary, 0, { sourceUnit: bearer, isRangedStrike: false });
    expect(other.damage).toBe(3);
  });
});
