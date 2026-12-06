import { expect, it, vi } from 'vitest';
import {
  availableMana, fight, forcePlaceSite, grantWard, isMinionDisabledHere, resolveMoveAndAttack,
  runPlacedSiteGenesisForTest, startGameForTest, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20,
});
function setup() {
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3; g.firstTurnSiteLock = { 1: false, 2: false };
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Air'], isWater: false };
  }));
  g.board[2][2].site!.controller = 2;
  return g;
}
function add(g: Game, name: string, x: number, y: number, more: Partial<Token> = {}): Token {
  const token: Token = { id: name, kind: 'Token', name, element: 'Earth', player: 1, x, y,
    region: 'surface', power: 1, def: 10, tapped: false, carrying: [], damage: 0, ...more };
  g.board[y][x].units.push(token);
  return token;
}
function equip(g: Game, name: string, opts: Partial<Artifact> = {}): Artifact {
  const item: Artifact = { id: name, kind: 'Artifact', name, player: 1, owner: 1,
    x: 2, y: 2, region: 'surface', ...opts };
  g.artifacts.push(item);
  return item;
}

it('enables Bound Spirit with a colocated same-region allied Spellcaster, or silences the restriction', () => {
  const g = setup();
  const spirit = add(g, 'Bound Spirit', 4, 2);
  add(g, 'Diagonal Spellcaster', 3, 1, { spellcaster: true });
  add(g, 'Buried Spellcaster', 4, 2, { spellcaster: true, region: 'underground' });
  expect(isMinionDisabledHere(g, spirit)).toBe(true);
  const caster = add(g, 'Colocated Spellcaster', 4, 2, { spellcaster: true });
  expect(isMinionDisabledHere(g, spirit)).toBe(false);
  (g as any)._tempSilencedUnits = { [caster.id]: g.turnNumber };
  expect(isMinionDisabledHere(g, spirit)).toBe(true);
  (g as any)._tempSilencedUnits[spirit.id] = g.turnNumber;
  expect(isMinionDisabledHere(g, spirit)).toBe(false);
});

it('resolves Bonfire by live carried location and printed type, not keyword-like names or other regions', async () => {
  const g = setup();
  g.board[2][2].site!.name = 'Bonfire';
  const carrier = add(g, 'Carrier', 3, 2);
  const weapon = equip(g, 'Nameless Relic', { subTypes: ['Weapon'], x: 0, y: 0, carriedBy: carrier.id });
  carrier.carrying.push(weapon.id);
  const decoy = equip(g, 'Sword Display', { subTypes: ['Monument'] });
  const submerged = equip(g, 'Buried Armor', { subTypes: ['Armor'], region: 'underground' });
  const card: Extract<Card, { kind: 'Site' }> = {
    id: 'bonfire', kind: 'Site', name: 'Bonfire', elements: ['Fire'], rarity: 'Ordinary',
  };
  await withModalQueueForTest(req => {
    if (req.kind !== 'confirm' || req.title !== 'Bonfire') throw new Error(`Unexpected ${req.title}`);
    req.resolve(true);
  }, async () => {
    runPlacedSiteGenesisForTest(g, 2, 2, 2, card);
    await vi.waitFor(() => expect(g.artifacts).not.toContain(weapon));
  });
  expect(g.artifacts).toEqual([decoy, submerged]);
});

const destination = { x: 2, y: 2, region: 'surface' } as const;
async function attack(g: Game, attacker: Token, opts: { target?: Token; defender?: Token } = {}) {
  await withModalQueueForTest(req => {
    if (req.kind === 'single' && req.title.endsWith('Choose Attack')) {
      req.resolve(req.options.find(opt => opt.label.includes('Attack Site'))?.value ?? null);
    } else if (req.kind === 'multi' && req.title === 'Defend') {
      const choice = req.options.find(opt => opt.label.startsWith(`${opts.defender?.name} @`));
      req.resolve(choice ? [choice.value] : []);
    } else if (req.kind === 'confirm') req.resolve(true);
    else throw new Error(`Unexpected prompt ${req.title}`);
  }, () => resolveMoveAndAttack(g, 1, attacker.id, destination,
    opts.target ? { preferredTargetUnitId: opts.target.id } : undefined));
}

it('collects the Bridge Troll toll only when an enabled Troll is an actual attack target', async () => {
  const g = setup();
  const attacker = add(g, 'Attacker', 2, 3);
  const troll = add(g, 'Bridge Troll', 2, 2, { player: 2 });
  const before = availableMana(g, 1);
  expect(before).toBeGreaterThan(0);
  fight(g, attacker, [troll], true);
  expect(availableMana(g, 1)).toBe(before);
  await attack(g, attacker, { target: troll });
  expect(availableMana(g, 1)).toBe(0);
  expect((g as any)._bridgeTrollMana[2]).toBe(before);
});

it('adds Boudicca’s +3 to successful siege damage, not to units that defend the site', async () => {
  const unopposed = setup();
  const raider = add(unopposed, 'Raider', 2, 3, { power: 2 });
  add(unopposed, 'Boudicca', 0, 3);
  await attack(unopposed, raider);
  expect(unopposed.avatars[2].life).toBe(15);

  const defended = setup();
  const challenger = add(defended, 'Raider', 2, 3, { power: 2 });
  add(defended, 'Boudicca', 0, 3);
  const guard = add(defended, 'Guard', 3, 2, { player: 2 });
  await attack(defended, challenger, { defender: guard });
  expect(guard.damage).toBe(2);
  expect(defended.avatars[2].life).toBe(20);
});

it('Boil destroys occupants in both regions, without bypassing Ward or damaging avatars', async () => {
  const g = setup();
  Object.assign(g.board[2][2].site!, { name: 'Lake', isWater: true, floodedByPid: 2 });
  const turtle = add(g, 'Tufted Turtles', 2, 2, { player: 2 });
  const fish = add(g, 'Fish', 2, 2, { player: 2, region: 'underwater' });
  const warded = add(g, 'Warded Minion', 2, 2);
  grantWard(warded, 1, g);
  expect(await runSpell(g, 1, { name: 'Boil' }, { kind: 'click', x: 2, y: 2 })).toBe(true);
  expect(g.board[2][2].units).not.toContain(turtle);
  expect(g.board[2][2].units).not.toContain(fish);
  expect(g.board[2][2].units).toContain(warded);
  expect(g.log.join('\n')).toContain('Ward protects Warded Minion from Boil');
  expect(g.log.join('\n')).not.toContain('retreat into their shells');
  expect(g.avatars[2].life).toBe(20);
});

it('Boil rejects paths through void and diagonal range longer than two real steps', async () => {
  const g = setup();
  const boil = { name: 'Boil' };
  Object.assign(g.board[1][2].site!, { name: 'Lake', isWater: true, floodedByPid: 2 });
  g.board[2][2].site = null;
  expect(await runSpell(g, 1, boil, { kind: 'click', x: 2, y: 1 })).toBe(false);
  Object.assign(g.board[1][3].site!, { name: 'Lake', isWater: true, floodedByPid: 2 });
  expect(await runSpell(g, 1, boil, { kind: 'click', x: 3, y: 1 })).toBe(false);
  g.board[2][2].site = { id: 'direct-step', name: 'Steppe', type: 'Site', elements: ['Air'], controller: 1, isWater: false };
  expect(await runSpell(g, 1, boil, { kind: 'click', x: 2, y: 1, declaredBoilSiteId: 'replaced-lake' })).toBe(false);
  expect(await runSpell(g, 1, boil, { kind: 'click', x: 2, y: 1 })).toBe(true);
});

it('offers a separate optional summon for each Bone Rabble in the site player’s cemetery', async () => {
  const g = setup();
  const rabble: Extract<Card, { kind: 'Unit' }> = {
    id: 'first', kind: 'Unit', name: 'Bone Rabble', element: 'Earth', cost: 1, threshold: {}, power: 1, spellcaster: undefined,
  };
  const chosen = { ...rabble, id: 'second' };
  g.cemetery[1].push(rabble, chosen);
  g.cemetery[2].push({ ...rabble, id: 'enemy' });
  g.board[1][1].site = null;
  let offered = 0;
  await withModalQueueForTest(req => {
    if (req.kind !== 'confirm' || req.title !== 'Bone Rabble') throw new Error(`Unexpected ${req.title}`);
    req.resolve(++offered === 2);
  }, async () => {
    forcePlaceSite(g, 1, 1, 1, { id: 'earth', kind: 'Site', name: 'High Ground', elements: ['Earth'], rarity: 'Ordinary' });
    await vi.waitFor(() => expect(g.board[1][1].units[0]).toHaveProperty('_srcCard', chosen));
  });
  expect(offered).toBe(2);
  expect(g.cemetery[1]).toEqual([rabble]);
  expect(g.cemetery[2]).toContainEqual({ ...rabble, id: 'enemy' });
});
