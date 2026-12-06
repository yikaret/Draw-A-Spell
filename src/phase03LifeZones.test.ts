import { expect, it, vi } from 'vitest';
import {
  activateDiluvianKraken, availableMana, beginCastFromHand, endTurnForTest, grantWard, handleUnitSummoned,
  resolvePendingPlayOnCell, startGameForTest, strikeDamagePlus, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', life: 20, power: 1,
});
const spell = (name: string): Extract<Card, { kind: 'Spell' }> => ({
  id: name, kind: 'Spell', name, element: 'Earth', cost: 1, threshold: {},
});
function setup(): Game {
  const g = startGameForTest({ avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { spellbook: [], atlas: [] }, 2: { spellbook: [], atlas: [] } } });
  g.turn = 1; g.phase = 'Main'; g.turnNumber = 7; g.firstTurnSiteLock = { 1: false, 2: false };
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Land', controller: 1, elements: ['Earth'], isWater: false };
  }
  return g;
}
function minion(g: Game, name: string, x: number, y: number, player: PlayerId, opts: Partial<Token> = {}) {
  const token: Token & { _srcCard: Extract<Card, { kind: 'Unit' }>; _ownerPid?: PlayerId } = {
    id: name, name, kind: 'Token', element: 'Earth', x, y, player, region: 'surface', power: 4,
    carrying: [], tapped: false, damage: 0, ...opts,
    _srcCard: { name, id: `${name}-card`, kind: 'Unit', threshold: {}, cost: 2, spellcaster: undefined, element: 'Earth', power: 4 },
  };
  g.board[y][x].units.push(token);
  return token;
}
function artifact(g: Game, name: string, x: number, y: number, opts: Partial<Artifact> = {}) {
  const art: Artifact = { id: name, kind: 'Artifact', name, x, y, owner: 1, player: 1, region: 'surface', ...opts };
  g.artifacts.push(art);
  g.board[y][x].artifacts.push(art);
  return art;
}

it('Deathwish halves the maximum, leaves lower current life alone, and caps subsequent Divine Healing', async () => {
  const g = setup();
  g.avatars[1].life = 7;
  g.avatars[2].life = 16;
  await expect(runSpell(g, 1, spell('Deathwish'), { kind: 'immediate' })).resolves.toBe(true);
  expect(g.avatars[1].life).toBe(7);
  expect(g.avatars[2].life).toBe(10);
  await expect(runSpell(g, 1, spell('Divine Healing'), { kind: 'immediate' })).resolves.toBe(true);
  expect(g.avatars[1].life).toBe(10);
  await runSpell(g, 1, spell('Deathwish'), { kind: 'immediate' });
  expect(g.avatars[1].life).toBe(5);
});

it('Deathwish does not restore life at Death’s Door', async () => {
  const g = setup();
  g.avatars[2].life = 0;
  g.avatars[2].deathsDoor = true;
  await runSpell(g, 1, spell('Deathwish'), { kind: 'immediate' });
  expect(g.avatars[2]).toMatchObject({ life: 0, deathsDoor: true, _maxLife: 10 });
});

it('Deep-Sea Mermaids draws from the bottom, triggers draw hooks, and obeys the Garden of Eden', () => {
  const g = setup();
  const mermaids = minion(g, 'Deep-Sea Mermaids', 1, 1, 1, { power: 1 });
  const strongest = minion(g, 'Strongest ally', 1, 2, 1, { power: 9 });
  artifact(g, 'Chains of Prometheus', 3, 1);
  g.board[2][2].site!.name = 'Garden of Eden';
  const top = spell('Top'), bottom = spell('Bottom');
  g.decks[1].spellbook = [top, bottom];
  handleUnitSummoned(g, 1, mermaids, mermaids._srcCard);
  expect(g.handSpells[1]).toEqual([bottom]);
  expect(strongest.tapped).toBe(true);
  const second = minion(g, 'Deep-Sea Mermaids', 0, 1, 1, { id: 'second-mermaids' });
  handleUnitSummoned(g, 1, second, second._srcCard);
  expect(g.handSpells[1]).toEqual([bottom]);
  expect(g.decks[1].spellbook).toEqual([top]);
});

it('Demon Hunter offers the same-location and orthogonal Demons and kills the selected one without damage', async () => {
  const g = setup();
  const hunter = minion(g, 'Demon Hunter', 1, 1, 1);
  const same = minion(g, 'Same-location Demon', 1, 1, 1, { subTypes: ['Demon'] });
  const diagonal = minion(g, 'Diagonal Demon', 2, 2, 2, { subTypes: ['Demon'] });
  const below = minion(g, 'Underground Demon', 2, 1, 2, { subTypes: ['Demon'], region: 'underground' });
  const selected = minion(g, 'Tufted Turtles', 2, 1, 2, { subTypes: ['Demon'] });
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(req.title);
    expect(req.options.map(option => option.value)).toEqual([same.id, selected.id]);
    req.resolve(selected.id);
  }, async () => {
    handleUnitSummoned(g, 1, hunter, hunter._srcCard);
    await vi.waitFor(() => expect(g.cemetery[2]).toContainEqual(selected._srcCard));
  });
  expect(g.board[2][2].units).toContain(diagonal);
  expect(g.board[1][2].units).toContain(below);
  expect(g.board[1][1].units).toContain(same);
  expect(selected.damage).toBe(0);
});

it('Demon Hunter cannot choose an enemy Demon hidden by Stealth', () => {
  const g = setup();
  const hunter = minion(g, 'Demon Hunter', 1, 1, 1);
  const demon = minion(g, 'Stealthed Demon', 2, 1, 2, { subTypes: ['Demon'], stealth: true });
  handleUnitSummoned(g, 1, hunter, hunter._srcCard);
  expect(g.board[1][2].units).toContain(demon);
});

it('Deliverance works around the selected caster, including Stealthed Evil, and banishes to the original owner', async () => {
  const g = setup();
  const caster = minion(g, 'Caster', 0, 0, 1, { spellcaster: true });
  const victim = minion(g, 'Taken Demon', 1, 1, 1, { subTypes: ['Demon'], stealth: true });
  victim._ownerPid = 2;
  const hidden = minion(g, 'Hidden enemy Evil', 0, 1, 2, { subTypes: ['Evil'], stealth: true });
  const far = minion(g, 'Distant Demon', 3, 3, 2, { subTypes: ['Demon'] });
  const below = minion(g, 'Buried Demon', 0, 1, 2, { subTypes: ['Demon'], region: 'underground' });
  await expect(runSpell(g, 1, spell('Deliverance'), { kind: 'immediate', casterId: caster.id })).resolves.toBe(true);
  expect(g.banished[2]).toHaveLength(2);
  expect(g.banished[2]).toEqual(expect.arrayContaining([victim._srcCard, hidden._srcCard]));
  expect(g.cemetery[2]).toEqual([]);
  expect(g.board[3][3].units).toContain(far);
  expect(g.board[1][0].units).toContain(below);
});

it('Defiler Spire charges each Evil-occupied site controller once, not its occupants', () => {
  const g = setup();
  g.board[0][0].site!.name = 'Defiler Spire';
  g.board[0][0].site!.controller = 2;
  minion(g, 'Raiding Demon', 3, 1, 2, { subTypes: ['Demon'] });
  minion(g, 'Raiding Undead', 3, 1, 2, { subTypes: ['Undead'] });
  minion(g, 'Buried Demon', 1, 1, 2, { subTypes: ['Demon'], region: 'underground', burrowing: true });
  endTurnForTest(g);
  expect(g.avatars[1].life).toBe(18);
  expect(g.avatars[2].life).toBe(20);
});

it('Devil’s Egg drains the bearer’s current site controller at either end of turn', () => {
  const g = setup();
  g.board[1][1].site!.controller = 2;
  const bearer = minion(g, 'Carrier', 1, 1, 1);
  const egg = artifact(g, "Devil's Egg", 3, 3, { carriedBy: bearer.id });
  bearer.carrying.push(egg.id);
  endTurnForTest(g);
  expect(g.avatars[1].life).toBe(20);
  expect(g.avatars[2].life).toBe(19);
  g.phase = 'Main';
  endTurnForTest(g);
  expect(g.avatars[2].life).toBe(18);
});

it('Desecrator Kite’s printed end-of-turn damage does not trigger while Silenced or disabled', () => {
  for (const state of ['enabled', 'silenced', 'disabled']) {
    const g = setup();
    const target = g.board[1][1].site!;
    target.controller = 2;
    const kite = minion(g, 'Desecrator Kite', 1, 1, 1, { airborne: true });
    if (state === 'silenced') Object.assign(g, { _tempSilencedUnits: { [kite.id]: g.turnNumber } });
    if (state === 'disabled') Object.assign(kite, { _stoneGazeDisabled: true });
    endTurnForTest(g);
    expect(g.avatars[2].life, state).toBe(state === 'enabled' ? 19 : 20);
  }
});

it('Desecrate makes a site strike before optionally consuming a real Desecrated Ground', async () => {
  const g = setup();
  const source: Extract<Card, { kind: 'Site' }> = { id: 'p2-physical', kind: 'Site', name: 'Land', elements: ['Earth'] };
  const target = g.board[1][1].site!;
  Object.assign(target, { controller: 2, _srcCard: source, _ownerPid: 2 });
  const original = target.id;
  const ground: Extract<Card, { kind: 'Site' }> = { id: 'replacement', kind: 'Site', name: 'Desecrated Ground', elements: ['Fire'] };
  g.decks[1].collection = [ground];
  minion(g, 'Evil ally', 1, 1, 1, { subTypes: ['Demon'] });
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(req.title);
    expect(g.avatars[2].life).toBe(16);
    req.resolve(ground.id);
  }, () => runSpell(g, 1, spell('Desecrate'), { kind: 'click', x: 1, y: 1 }));
  expect(g.board[1][1].site).toMatchObject({ id: original, name: 'Desecrated Ground', controller: 2, _srcCard: ground });
  expect(g.decks[1].collection).toEqual([]);
  expect(g.banished[2]).toEqual([source]);
});

it('Diluvian Kraken makes simultaneous one-way strikes on allies and enemies only at the surface', () => {
  const g = setup();
  g.board[1][1].site!.isWater = true;
  const kraken = minion(g, 'Diluvian Kraken', 1, 1, 1, { power: 8, region: 'underwater', submerge: true });
  const ally = minion(g, 'Nearby ally', 2, 1, 1, { power: 12 });
  const enemy = minion(g, 'Nearby enemy', 1, 1, 2, { power: 12 });
  const under = minion(g, 'Below', 1, 1, 2, { power: 12, region: 'underwater', submerge: true });
  expect(activateDiluvianKraken(g, 1, kraken.id)).toBe(true);
  expect([kraken.region, kraken.tapped, kraken.damage]).toEqual(['surface', true, 0]);
  expect([ally.damage, enemy.damage, under.damage]).toEqual([8, 8, 0]);
  expect(activateDiluvianKraken(g, 1, kraken.id)).toBe(false);
});

it.each(['Dispel', 'Disenchant'])('%s resolves against a site Ward before affecting anything at the location', async name => {
  const g = setup();
  const x = g.avatars[1].x!, y = g.avatars[1].y! - 1;
  const site = g.board[y][x].site!;
  site.controller = 2;
  grantWard(site, 1, g);
  const item = artifact(g, 'Protected artifact', x, y);
  const params = { kind: 'click', x, y, casterId: g.avatars[1].id } as const;
  await expect(runSpell(g, 1, spell(name), params)).resolves.toBe(true);
  expect(g.artifacts).toContain(item);
  expect(g.log).toContain(`Ward protects the location at Land from ${name}.`);
  await expect(runSpell(g, 1, spell(name), params)).resolves.toBe(true);
  expect(g.artifacts).not.toContain(item);
});

it('Desecrated Ground boosts subterranean Evil until its printed site ability is Silenced', () => {
  const g = setup();
  g.board[1][1].site!.name = 'Desecrated Ground';
  const demon = minion(g, 'Buried Demon', 1, 1, 2, { subTypes: ['Demon'], region: 'underground', burrowing: true });
  expect(strikeDamagePlus(g, demon)).toBe(5);
  g.auras.push({ id: 'acid', name: 'Acid Rain', kind: 'Aura', player: 1, cost: 3, threshold: {}, element: 'Water',
    shape: '2x2', anchor: { x: 1, y: 1 }, effect: { silenceSitesArtifacts: true } });
  expect(strikeDamagePlus(g, demon)).toBe(4);
});

it('Disintegrate declares its chosen minion before mana and banishes both it and carried artifacts without Deathrite', async () => {
  const g = setup();
  const { x, y } = g.avatars[1];
  const target = minion(g, 'Hemogoblin', x, y - 1, 1);
  target._ownerPid = 2;
  const decoy = minion(g, 'Other choice', x, y - 1, 2);
  const item = artifact(g, 'Foreign relic', x, y - 1, { owner: 2, player: 1, carriedBy: target.id });
  target.carrying.push(item.id);
  const card = spell('Disintegrate');
  g.handSpells[1].push(card);
  const before = availableMana(g, 1);
  await withModalQueueForTest(req => {
    if (req.kind === 'confirm') req.resolve(true);
    else if (req.kind === 'single' && req.title === 'Disintegrate') {
      expect(availableMana(g, 1)).toBe(before);
      expect(req.options.map(option => option.value)).toEqual([target.id, decoy.id]);
      req.resolve(target.id);
    } else throw new Error(req.title);
  }, async () => {
    await beginCastFromHand(g, 1, card.id);
    await resolvePendingPlayOnCell(g, x, y - 1);
  });
  expect(availableMana(g, 1)).toBe(before - 1);
  expect(g.board[y - 1][x].units).toEqual([decoy]);
  expect(g.artifacts).not.toContain(item);
  expect(g.banished[2].map(c => c.name)).toEqual(['Foreign relic', 'Hemogoblin']);
  expect(g.cemetery[2]).toEqual([]);
  expect(g.avatars[1]).not.toHaveProperty('_maxLife');
});

it('Disintegrate respects enemy Ward and validates the selected caster’s region', async () => {
  const g = setup();
  const caster = minion(g, 'Water caster', 0, 0, 1, { region: 'underwater', submerge: true, spellcaster: true });
  const surface = minion(g, 'Warded surface minion', 0, 1, 2);
  grantWard(surface, 1, g);
  const submerged = minion(g, 'Submerged minion', 0, 1, 2, { region: 'underwater', submerge: true });
  const card = spell('Disintegrate');
  await expect(runSpell(g, 1, card, { kind: 'click', x: 0, y: 1, casterId: caster.id })).resolves.toBe(false);
  await expect(runSpell(g, 1, card, { kind: 'click', x: 0, y: 1, casterId: caster.id, targetRegion: 'underwater' })).resolves.toBe(true);
  expect(g.banished[2]).toEqual([submerged._srcCard]);
  expect(g.board[1][0].units).toEqual([surface]);
  expect(surface).toHaveProperty('_ward', 1);
});
