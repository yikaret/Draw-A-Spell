import { describe, expect, it, vi } from 'vitest';
import {
  availableMana, beginCastFromHand, endTurnForTest, grantWard, handleUnitSummoned, killUnitDirect, playUnitFromHand, resolvePendingPlayOnCell,
  startGameForTest, withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', life: 20, power: 1,
  });
  const g = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.turn = 1;
  g.turnNumber = 3;
  g.phase = 'Main';
  g.viewRegion = 'surface';
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  }
  return g;
}

function minion(g: Game, name: string, x: number, y: number, rarity = 'Elite', region: Token['region'] = 'surface', pid: 1 | 2 = 2) {
  const c: Extract<Card, { kind: 'Unit' }> = { id: `${name}-card`, name, kind: 'Unit', element: 'Earth', cost: 1, power: 5, threshold: {}, rarity, spellcaster: undefined };
  const u: Token = { id: name, name, kind: 'Token', x, y, region, player: pid, element: 'Earth', power: 5, damage: 0, tapped: false, carrying: [] };
  Object.assign(u, { _srcCard: c });
  g.board[y][x].units.push(u);
  return [u, c] as const;
}

describe('Phase 1 target and destruction audits', () => {
  it('lets Angry Mob choose a true adjacent target including its square, and kills rather than dealing damage', async () => {
    const g = setup();
    const [mob, card] = minion(g, 'Angry Mob', 2, 2, 'Exceptional', 'surface', 1);
    const [same] = minion(g, 'Tufted Turtles', 2, 2);
    const [edge] = minion(g, 'Edge', 2, 1);
    const [diagonal] = minion(g, 'Diagonal', 1, 1);
    const [buried] = minion(g, 'Buried', 2, 1, 'Elite', 'underground');
    await withModalQueueForTest(req => {
      if (req.kind !== 'single' || req.title !== 'Angry Mob — Genesis') throw new Error('Expected target choice');
      expect(req.options.map(option => option.value).sort()).toEqual([same.id, edge.id].sort());
      req.resolve(same.id);
    }, async () => {
      handleUnitSummoned(g, 1, mob, card);
      await vi.waitFor(() => expect(g.board[2][2].units).not.toContain(same));
    });
    expect(g.board[1][2].units).toEqual(expect.arrayContaining([edge, buried]));
    expect(g.board[1][1].units).toContain(diagonal);
  });

  it('lets a Ward replace Angry Mob destruction even on an allied target', () => {
    const g = setup();
    const [mob, card] = minion(g, 'Angry Mob', 2, 2, 'Exceptional', 'surface', 1);
    const [ally] = minion(g, 'Warded ally', 2, 2, 'Unique', 'surface', 1);
    grantWard(ally, 1, g);
    handleUnitSummoned(g, 1, mob, card);
    expect(ally).not.toHaveProperty('_ward');
    expect(g.board[2][2].units).toContain(ally);
  });

  it('Apply Alkahest rejects a distant site before payment or Sturmgeist reaction', async () => {
    const g = setup();
    const card: Extract<Card, { kind: 'Spell' }> = {
      id: 'alkahest', name: 'Apply Alkahest', kind: 'Spell', element: 'Water', cost: 4, threshold: {},
    };
    g.handSpells[1].push(card);
    const mana = availableMana(g, 1);
    const [sturmgeist] = minion(g, 'Sturmgeist', g.avatars[1].x, g.avatars[1].y - 1);
    const from = { x: sturmgeist.x, y: sturmgeist.y };
    await beginCastFromHand(g, 1, card.id);
    await resolvePendingPlayOnCell(g, 0, 0);
    expect(g.handSpells[1]).toContain(card);
    expect(availableMana(g, 1)).toBe(mana);
    expect(sturmgeist).toMatchObject(from);
  });

  it('Apply Alkahest destroys at both locations of a nearby site without dealing damage', async () => {
    const g = setup();
    const { x, y } = g.avatars[1];
    const [surface] = minion(g, 'Tufted Turtles', x, y - 1);
    const [under] = minion(g, 'Burrower', x, y - 1, 'Elite', 'underground');
    const [warded] = minion(g, 'Warded', x, y - 1);
    const [outside] = minion(g, 'Outside', x, y - 2);
    grantWard(warded, 1, g);
    const artifact: Artifact = { id: 'a', kind: 'Artifact', name: 'Just a Rock', x, y: y - 1, region: 'underground', carriedBy: null, player: 2, owner: 2 };
    g.artifacts.push(artifact);
    g.board[y - 1][x].artifacts.push(artifact);
    const aura = { id: 'fog', kind: 'Aura', name: 'Test aura', player: 2, anchor: { x, y: y - 1 }, element: 'Water', shape: '2x2', cost: 1, threshold: {} } satisfies Game['auras'][number];
    g.auras.push(aura);
    expect(await runSpell(g, 1, { name: 'Apply Alkahest' }, { kind: 'click', x, y: y - 1 })).toBe(true);
    expect(g.board[y - 1][x].units).not.toContain(surface);
    expect(g.board[y - 1][x].units).not.toContain(under);
    expect(g.board[y - 1][x].units).toContain(warded);
    expect(warded).not.toHaveProperty('_ward');
    expect(g.board[y - 2][x].units).toContain(outside);
    expect(g.artifacts).not.toContain(artifact);
    expect(g.auras).not.toContain(aura);
    expect(g.avatars[1].life).toBe(20);
  });
});

describe('Phase 1 site-linked healing and Genesis', () => {
  it.each(['controlled', 'uncontrolled', 'void', 'silenced'] as const)(
    'Angel’s Egg checks its site controller and Silence at the end of a turn (%s)', mode => {
      const g = setup();
      g.avatars[1].life = 18;
      g.avatars[2].life = 18;
      const site = g.board[1][1].site!;
      site.controller = mode === 'uncontrolled' ? null : 2;
      if (mode === 'void') g.board[1][1].site = null;
      if (mode === 'silenced') g.auras.push({ id: 'rain', kind: 'Aura', name: 'Acid Rain', player: 1,
        anchor: { x: 1, y: 1 }, element: 'Water', shape: 'single', cost: 1, threshold: {}, effect: { silenceSitesArtifacts: true } });
      const egg: Artifact = { id: 'egg', kind: 'Artifact', name: "Angel's Egg", x: 1, y: 1,
        region: mode === 'void' ? 'void' : 'surface', carriedBy: null, player: 1, owner: 1 };
      g.artifacts.push(egg);
      g.board[1][1].artifacts.push(egg);
      endTurnForTest(g);
      expect(g.avatars[1].life).toBe(18);
      expect(g.avatars[2].life).toBe(mode === 'controlled' ? 19 : 18);
    },
  );

  it.each([false, true])('Apprentice Wizard uses common entry Genesis and respects Silence (%s)', silenced => {
    const g = setup();
    const [wizard, card] = minion(g, 'Apprentice Wizard', 2, 2, 'Ordinary', 'surface', 1);
    const draw: Extract<Card, { kind: 'Spell' }> = { id: 'draw', kind: 'Spell', name: 'Browse', cost: 1, element: 'Air', threshold: {} };
    g.decks[1].spellbook.push(draw);
    if (silenced) g.auras.push({ id: 'silence', kind: 'Aura', name: 'Silence', player: 2, anchor: { x: 2, y: 2 },
      element: 'Air', shape: 'single', cost: 1, threshold: {}, effect: { silence: true } });
    handleUnitSummoned(g, 1, wizard, card);
    expect(g.handSpells[1]).toEqual(silenced ? [] : [draw]);
    expect(g.decks[1].spellbook).toEqual(silenced ? [draw] : []);
  });

  it('draws exactly one Apprentice Wizard Genesis spell during the ordinary hand cast', async () => {
    const g = setup();
    const wizard: Extract<Card, { kind: 'Unit' }> = { id: 'wizard', kind: 'Unit', name: 'Apprentice Wizard',
      power: 1, cost: 3, element: 'Air', threshold: {}, spellcaster: true };
    const top: Extract<Card, { kind: 'Spell' }> = { id: 'first', kind: 'Spell', name: 'Browse', cost: 1, element: 'Air', threshold: {} };
    const bottom = { ...top, id: 'second' };
    g.decks[1].spellbook.push(top, bottom);
    g.handSpells[1].push(wizard);
    Object.assign(g, { _pendingUnitMode: { pid: 1, cardId: wizard.id, region: 'surface', source: 'hand' } });
    await withModalQueueForTest(req => {
      if (req.kind !== 'confirm') throw new Error(`Unexpected prompt: ${req.title}`);
      req.resolve(true);
    }, () => playUnitFromHand(g, 1, 2, 2, 'surface'));
    expect(g.handSpells[1]).toEqual([top]);
    expect(g.decks[1].spellbook).toEqual([bottom]);
  });
});

describe('Apostles of Thamariel search and bound Angel', () => {
  const angel: Extract<Card, { kind: 'Unit' }> = { id: 'found-angel', kind: 'Unit', name: 'Test Angel', element: 'Air',
    cost: 3, threshold: {}, power: 3, subTypes: ['Angel'], spellcaster: undefined };
  const spell = (id: string): Card => ({ id, kind: 'Spell', name: 'Browse', element: 'Air', cost: 1, threshold: {} });

  it('summons the actual drawn Angel without copying it to the cemetery, then banishes it without dealing damage', async () => {
    const g = setup();
    const [apostles, source] = minion(g, 'Apostles of Thamariel', 2, 2, 'Elite', 'surface', 1);
    g.decks[1].spellbook.push(angel, spell('other'));
    await withModalQueueForTest(req => {
      if (req.kind !== 'single' || req.title !== 'Apostles of Thamariel') throw new Error('Expected Apostles choice');
      expect(req.pid).toBe(1);
      req.resolve(angel.id);
    }, async () => {
      handleUnitSummoned(g, 1, apostles, source);
      await vi.waitFor(() => expect(g.board[2][2].units).toContainEqual(expect.objectContaining({ name: angel.name })));
    });
    const summoned = g.board[2][2].units.find(entry => entry.name === angel.name)!;
    expect(summoned).toMatchObject({ _srcCard: { id: angel.id } });
    expect(g.cemetery[1]).not.toContainEqual(expect.objectContaining({ id: angel.id }));
    grantWard(summoned, 1, g);
    killUnitDirect(g, apostles);
    expect(g.board[2][2].units).not.toContain(summoned);
    expect(g.banished[1]).toContainEqual(expect.objectContaining({ id: angel.id }));
    expect(g.cemetery[1]).not.toContainEqual(expect.objectContaining({ id: angel.id }));
  });

  it.each([false, true])('shuffles even if no Angel is summoned (Angel offered: %s)', offered => {
    const g = setup();
    const [apostles, source] = minion(g, 'Apostles of Thamariel', 2, 2, 'Elite', 'surface', 1);
    const deck = [spell('a'), spell('b'), offered ? angel : spell('c')];
    g.decks[1].spellbook.push(...deck);
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0);
    return withModalQueueForTest(req => {
      if (req.kind !== 'single' || !offered) throw new Error('Unexpected Apostles choice');
      req.resolve(null);
    }, async () => {
      handleUnitSummoned(g, 1, apostles, source);
      await vi.waitFor(() => expect(g.decks[1].spellbook.map(entry => entry.id)).toEqual([deck[1].id, deck[2].id, deck[0].id]));
      expect(g.board[2][2].units).toEqual([apostles]);
    }).finally(() => rng.mockRestore());
  });
});
