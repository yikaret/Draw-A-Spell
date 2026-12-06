import { describe, expect, it } from 'vitest';
import {
  availableMana, beginCastFromAlgorHand, endTurnForTest, moveUnitTo, resolveImmediateSpell, resolvePendingPlayOnCell,
  startGameForTest, withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

type Magic = Extract<Card, { kind: 'Spell' }>;

function createGame(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', life: 20, power: 1, element: 'Air',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1;
  game.turnNumber = 3;
  game.phase = 'Main';
  game.firstTurnSiteLock = { 1: false, 2: false };
  (game as any)._cpuPlayerIds = [1];
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Air'], isWater: false };
  }
  return game;
}

function placeUnit(game: Game, name: string, x: number, y: number, options: Partial<Token> = {}): Token {
  const token: Token & { _srcCard?: Extract<Card, { kind: 'Unit' }> } = {
    id: name, name, x, y, kind: 'Token', region: 'surface', player: 2, element: 'Air',
    power: 4, tapped: false, carrying: [], damage: 0, ...options,
  };
  token._srcCard = {
    id: `card-${name}`, kind: 'Unit', name, element: 'Air', cost: 1, threshold: {},
    power: token.power, subTypes: token.subTypes, airborne: token.airborne, spellcaster: token.spellcaster,
  };
  game.board[y][x].units.push(token);
  return token;
}

function addMagic(g: Game, name: string, cost = 3): Magic {
  const card: Magic = { id: `spell-${name}`, kind: 'Spell', name, element: 'Air', cost, threshold: {} };
  g.handSpells[1].push(card);
  return card;
}

function giveBrowseCard(g: Game) {
  const top: Magic = { id: 'top', kind: 'Spell', name: 'Zap!', element: 'Air', cost: 1, threshold: {} };
  g.decks[1].spellbook.push(top);
  return top;
}

function geist(g: Game, x: number, y: number) {
  return placeUnit(g, 'Sturmgeist', x, y, { airborne: true, power: 3, subTypes: ['Spirit'] });
}

function alive(g: Game, unit: Token) {
  return g.board.flat().some(cell => cell.units.some(other => other.id === unit.id));
}

describe('Sturmgeist and the casting storyline', () => {
  it('a Giant Shark interrupts the Geist step before it can strike the caster; the original paid Magic still resolves',async()=>{
    const g=createGame(),caster=placeUnit(g,'Caster',2,1,{player:1,power:1,spellcaster:true}),spirit=geist(g,3,2);
    (g as any)._cpuPlayerIds=[2];
    for(const [x,y] of [[2,1],[1,1],[2,0],[1,0]])Object.assign(g.board[y][x].site!,{isWater:true,elements:['Water']});
    const shark=placeUnit(g,'Giant Shark',1,0,{player:1,power:5,submerge:true});(shark as any)._waterbound=true;
    const spell=addMagic(g,'Browse'),top=giveBrowseCard(g);
    await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(q.options[0].value);if(q.kind==='confirm')q.resolve(true);},()=>resolveImmediateSpell(g,1,spell,{forcedCaster:caster}));
    expect(g.log.some(l=>l.includes('Giant Shark reaches Sturmgeist'))).toBe(true);expect(alive(g,spirit)).toBe(false);
    expect(alive(g,caster)).toBe(true);expect(g.log.some(l=>l.includes('Sturmgeist strikes'))).toBe(false);
    expect(g.cemetery[1].map(c=>c.id)).toContain(spell.id);expect((g as any)._lookX).toMatchObject({pid:1,toTake:1,cards:[{id:top.id}]});
  });
  it('pays before the Geist steps diagonally and strikes; Browse cannot resolve after its caster dies', async () => {
    const g = createGame();
    const caster = placeUnit(g, 'Caster', 2, 1, { player: 1, power: 1, spellcaster: true });
    const watcher = geist(g, 3, 2);
    const spell = addMagic(g, 'Browse');
    const top = giveBrowseCard(g);
    const mana = availableMana(g, 1);

    await resolveImmediateSpell(g, 1, spell, { forcedCaster: caster });

    expect(watcher).toMatchObject({ x: 2, y: 1, tapped: false });
    expect(alive(g, caster)).toBe(false);
    expect(availableMana(g, 1)).toBe(mana - spell.cost);
    expect(g.decks[1].spellbook).toContain(top);
    expect(g.handSpells[1]).not.toContain(spell);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ name: spell.name }));
    const chronological = [...g.log].reverse().join('\n');
    expect(chronological).toMatch(/spends 3[\s\S]*Sturmgeist steps[\s\S]*Caster is destroyed[\s\S]*Browse resolves without effect/);
  });

  it('strikes a caster on the same location before clicked Lightning Bolt; the declared target then survives', async () => {
    const g = createGame();
    const caster = placeUnit(g, 'Caster', 2, 1, { player: 1, power: 1, spellcaster: true });
    const watcher = geist(g, 2, 1);
    const target = placeUnit(g, 'Lightning target', 2, 0);
    const spell = addMagic(g, 'Lightning Bolt');
    (g as any)._pendingPlay = { pid: 1, kind: 'spell', cardId: spell.id, forcedCasterId: caster.id };

    await resolvePendingPlayOnCell(g, target.x, target.y);

    expect(watcher).toMatchObject({ x: 2, y: 1 });
    expect(alive(g, caster)).toBe(false);
    expect(target.damage).toBe(0);
    expect(g.log.some(line => line.includes('Sturmgeist strikes'))).toBe(true);
    expect(g.cemetery[1].map(c => c.name)).toContain('Lightning Bolt');
  });

  it('does not react to an illegal click that cannot declare a Lightning Bolt target', async () => {
    const g = createGame();
    const caster = placeUnit(g, 'Caster', 2, 1, { player: 1, power: 1, spellcaster: true });
    const watcher = geist(g, 3, 2);
    const spell = addMagic(g, 'Lightning Bolt');
    g.board[0][0].site = null; // This square has only a Void location, not Surface.
    (g as any)._pendingPlay = { pid: 1, kind: 'spell', cardId: spell.id, forcedCasterId: caster.id };
    const mana = availableMana(g, 1);

    await resolvePendingPlayOnCell(g, 0, 0);

    expect(watcher).toMatchObject({ x: 3, y: 2 });
    expect(alive(g, caster)).toBe(true);
    expect(g.handSpells[1]).toContain(spell);
    expect(availableMana(g, 1)).toBe(mana);
  });

  it('does not react to a site casting a Magic', async () => {
    const g = createGame();
    const site = g.board[1][2].site!;
    site.name = 'River of Flame';
    const watcher = geist(g, 3, 2);
    const spell = addMagic(g, 'Browse');
    const top = giveBrowseCard(g);
    const caster: Token = {
      id: `${site.id}:SPELLCASTER`, name: site.name, kind: 'Token', x: 2, y: 1,
      player: 1, region: 'surface', element: 'Fire', spellcaster: true, tapped: false, carrying: [],
    };

    await resolveImmediateSpell(g, 1, spell, { forcedCaster: caster });

    expect(watcher).toMatchObject({ x: 3, y: 2 });
    expect(g.handSpells[1]).toContain(top);
    expect(g.log.some(line => /^Sturmgeist (steps|strikes)/.test(line))).toBe(false);
  });

  it('does not react to an Omphalos casting with its own private hand', async () => {
    const g = createGame();
    const watcher = geist(g, 2, 1);
    const top = giveBrowseCard(g);
    const card: Magic = { id: 'private-browse', kind: 'Spell', name: 'Browse', element: 'Water', cost: 1, threshold: {} };
    const omphalos: Artifact = {
      id: 'algor', kind: 'Artifact', name: 'Algor Omphalos', player: 1, owner: 1,
      x: 2, y: 1, region: 'surface', carriedBy: null,
    };
    (omphalos as any)._algorHand = [card];
    g.artifacts.push(omphalos);
    g.board[1][2].artifacts.push(omphalos);

    await beginCastFromAlgorHand(g, 1, omphalos, card.id);

    expect(watcher).toMatchObject({ x: 2, y: 1 });
    expect(g.handSpells[1]).toContain(top);
    expect(g.log.some(line => /^Sturmgeist (steps|strikes)/.test(line))).toBe(false);
  });

  it('waits for Black Cat to choose the current Lightning Bolt roll', async () => {
    const g = createGame();
    const first = placeUnit(g, 'First target', 2, 2);
    const second = placeUnit(g, 'Second target', 2, 2);
    placeUnit(g, 'Black Cat', 4, 1, { power: 1 });
    const spell = addMagic(g, 'Lightning Bolt', 2);
    (g as any)._pendingPlay = { pid: 1, kind: 'spell', cardId: spell.id, forcedCasterId: g.avatars[1].id };
    const mana = availableMana(g, 1);
    let offered = 0;

    await withModalQueueForTest(request => {
      if (request.kind !== 'single' || request.title !== 'Black Cat') throw new Error(`Unexpected ${request.title}`);
      expect(request.pid).toBe(2);
      expect([first.damage, second.damage]).toEqual([0, 0]);
      expect(availableMana(g, 1)).toBe(mana - 2);
      offered++;
      request.resolve(request.options.find(option => option.label.startsWith(second.name))!.value);
    }, () => resolvePendingPlayOnCell(g, 2, 2));

    expect(offered).toBe(1);
    expect([first.damage, second.damage]).toEqual([0, 3]);
  });
});

describe('Kiss of Death', () => {
  it('a non-Spellcaster Skeleton may cast it; Tufted Turtles cannot use damage prevention against kill', async () => {
    const g = createGame();
    const caster = placeUnit(g, 'Skeleton', 2, 1, { player: 1, power: 1, subTypes: ['Undead'] });
    const target = placeUnit(g, 'Tufted Turtles', 2, 1);
    const spell = addMagic(g, 'Kiss of Death');

    await resolveImmediateSpell(g, 1, spell, { forcedCaster: caster });

    expect(alive(g, caster)).toBe(true);
    expect(alive(g, target)).toBe(false);
    expect(g.cemetery[1].map(c => c.name)).toContain('Kiss of Death');
  });

  it.each(['moved', 'missing'] as const)('never retargets when the announced minion is %s', async alteration => {
    const g = createGame();
    const caster = placeUnit(g, 'Skeleton', 2, 1, { player: 1, power: 1, subTypes: ['Undead'] });
    const target = placeUnit(g, 'Declared target', 2, 1);
    const replacement = placeUnit(g, 'Unchosen target', 2, 1);
    if (alteration === 'moved') expect(moveUnitTo(g, target, 3, 1, 'surface')).toBe(true);
    else g.board[1][2].units = g.board[1][2].units.filter(u => u.id !== target.id);

    expect(await runSpell(g, 1, { name: 'Kiss of Death' }, { kind: 'immediate', casterId: caster.id, declaredKissTarget: target.id })).toBe(true);

    expect(alive(g, replacement)).toBe(true);
    expect(alive(g, caster)).toBe(true);
    if (alteration === 'moved') expect(alive(g, target)).toBe(true);
    expect(g.log.some(line => line.includes('no longer a legal minion here'))).toBe(true);
  });

  it('spends nothing without a legal target to announce', async () => {
    const g = createGame();
    const caster = g.avatars[1];
    geist(g, caster.x, caster.y - 1);
    const spell = addMagic(g, 'Kiss of Death');
    const mana = availableMana(g, 1);

    await resolveImmediateSpell(g, 1, spell, { forcedCaster: caster });

    expect(g.handSpells[1]).toContain(spell);
    expect(availableMana(g, 1)).toBe(mana);
    expect(caster.life).toBe(20);
  });
});

describe('Court Jester random discard', () => {
  it('awaits the opposing Black Cat chooser and exposes only card backs', async () => {
    const g = createGame();
    const caster = g.avatars[1];
    placeUnit(g, 'Court Jester', caster.x, caster.y, { player: 1 });
    placeUnit(g, 'Black Cat', 0, 1, { power: 1 });
    const spell = addMagic(g, 'Hidden spell');
    g.handAtlas[1].push({ id: 'secret-site', kind: 'Site', name: 'Hidden site', elements: ['Air'] });
    let offered = 0;

    await withModalQueueForTest(request => {
      if (request.kind !== 'single' || request.title !== 'Black Cat') throw new Error(`Unexpected ${request.title}`);
      expect(request.pid).toBe(2);
      expect(request.options.map(option => option.label)).toEqual(['Spell 1', 'Site 1']);
      expect(g.handSpells[1]).toContain(spell);
      expect(g.handAtlas[1]).toHaveLength(1);
      expect(g.turn).toBe(1);
      offered++;
      request.resolve(request.options[1].value);
    }, async () => {
      endTurnForTest(g);
      expect(g.turn).toBe(1);
      await new Promise<void>(resolve => setImmediate(resolve));
    });

    expect(offered).toBe(1);
    expect(g.handSpells[1]).toContain(spell);
    expect(g.handAtlas[1]).toHaveLength(0);
    expect(g.cemetery[1].map(card => card.id)).toContain('secret-site');
    expect(g.turn).toBe(2);
  });
});
