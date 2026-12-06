import { describe, expect, it, vi } from 'vitest';
import {
  activateElderRuins, activateFaeCity, activateFlamecaller, availableMana, damageUnit, endTurnForTest, fight, forcePlaceSite, grantWard,
  canSummonHere, handleUnitSummoned, moveAlongBasicMovementPath, pickUpArtifacts,
  resolveArchangelMichaelGenesis, resolveReleasedMinionGenesis, siteAbilitiesSuppressedAt, startGameForTest, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Region, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function world(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, name: 'Sorcerer', kind: 'Avatar', element: 'Air', life: 20, power: 1, code: 'SORCERER',
  });
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3; g.firstTurnSiteLock = { 1: false, 2: false };
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { type: 'Site', id: `s${x},${y}`, name: 'Valley', isWater: false, elements: ['Earth'], controller: 1 };
  }
  return g;
}

function add(g: Game, id: string, player: PlayerId, x: number, y: number, region: Region = 'surface'): Token {
  const u: Token = { id, name: id, kind: 'Token', player, x, y, region, power: 8, damage: 0, carrying: [], tapped: false, element: 'Earth' };
  g.board[y][x].units.push(u);
  return u;
}

function water(g: Game, x: number, y: number, name = 'Pond') {
  Object.assign(g.board[y][x].site!, { name, isWater: true, elements: ['Water'] });
}

it('Flamecaller declares first; cancelled shots keep all fuel, and multi-element Fire fuels the accepted shot', async () => {
  const g = world();
  const av = g.avatars[1];
  Object.assign(av, { name: 'Flamecaller', region: 'surface', tapped: false });
  const target = add(g, 'Target', 2, av.x, av.y - 1);
  const creature: Extract<Card, { kind: 'Unit' }> = {
    id: 'dual', kind: 'Unit', name: 'Earth/Fire', element: 'Earth', cost: 2, threshold: { Earth: 1, Fire: 2 }, spellcaster: undefined,
  };
  const other = { ...creature, id: 'earth', threshold: { Earth: 2 } };
  g.cemetery[1] = [creature, other];
  await withModalQueueForTest(req => { if (req.kind === 'single') req.resolve(null); },
    async () => expect(await activateFlamecaller(g, 1)).toBe(false));
  expect(g.cemetery[1]).toEqual([creature, other]);
  expect(av.tapped).toBe(false);
  await withModalQueueForTest(req => { if (req.kind === 'single') req.resolve('N'); },
    async () => expect(await activateFlamecaller(g, 1)).toBe(true));
  expect(av.tapped).toBe(true);
  expect(g.cemetery[1]).toEqual([other]);
  expect(g.banished[1]).toContainEqual(creature);
  expect(target.damage).toBe(2);
});

function acid(g: Game, x: number, y: number) {
  g.auras.push({ id: 'acid', kind: 'Aura', name: 'Acid Rain', player: 2, cost: 1, element: 'Water', threshold: {},
    shape: 'single', anchor: { x, y }, effect: { silenceSitesArtifacts: true } });
}

describe('Phase 4 gap closure', () => {
  it.each(['underground', 'underwater'] as const)('Fae City taps a Faerie %s and hits only that region', async region => {
    const g = world();
    if (region === 'underwater') { water(g, 1, 1, 'Fae City'); water(g, 2, 1); }
    else g.board[1][1].site!.name = 'Fae City';
    const faerie = add(g, 'Ready Faerie', 1, 1, 1, region);
    faerie.subTypes = ['Faerie'];
    const enemy = add(g, 'Regional target', 2, 2, 1, region);
    const surface = add(g, 'Surface target', 2, 2, 1);
    await withModalQueueForTest(req => {
      if (req.kind === 'single') {
        expect(req.pid).toBe(1);
        req.resolve('E');
      }
    }, async () => expect(await activateFaeCity(g, 1, 1, 1)).toBe(true));
    expect(faerie.tapped).toBe(true);
    expect(enemy.damage).toBe(1);
    expect(surface.damage).toBe(0);
  });

  it('Fae City does not pay the tap if the player cancels or the Faerie becomes unable to tap', async () => {
    const g = world();
    g.board[1][1].site!.name = 'Fae City';
    const faerie = add(g, 'Ready Faerie', 1, 1, 1, 'underground');
    faerie.subTypes = ['Faerie'];
    for (const cancel of [true, false]) {
      await withModalQueueForTest(req => {
        if (req.kind === 'single') {
          if (!cancel) faerie.summonedThisTurn = true;
          req.resolve(cancel ? null : 'N');
        }
      }, async () => expect(await activateFaeCity(g, 1, 1, 1)).toBe(false));
      expect(faerie.tapped).toBe(false);
    }
  });

  it('Elder Ruins sacrifices the selected Warded minion and casts the exact collection Shoggoth submerged', async () => {
    const g = world();
    water(g, 1, 1, 'Elder Ruins');
    const victim = add(g, 'Sacrifice me', 1, 1, 1, 'underwater');
    const realVictim: Extract<Card, { kind: 'Unit' }> = {
      id: 'physical-sacrifice', name: victim.name, kind: 'Unit', cost: 1, element: 'Water', threshold: {}, submerge: true, spellcaster: undefined,
    };
    Object.assign(victim, { _srcCard: realVictim, _ownerPid: 1 });
    grantWard(victim, 1, g);
    const other = add(g, 'Other friendly minion', 1, 1, 1);
    const shoggoth: Extract<Card, { kind: 'Unit' }> = {
      id: 'exact-collection-card', kind: 'Unit', name: 'Shoggoth', element: 'Water', submerge: true, threshold: { Water: 1 }, cost: 2, spellcaster: undefined,
    };
    g.decks[1].collection = [shoggoth];
    const before = availableMana(g, 1);
    await withModalQueueForTest(req => { if (req.kind === 'single') req.resolve(victim.id); },
      async () => expect(await activateElderRuins(g, 1, 1, 1)).toBe(true));
    expect(g.cemetery[1]).toContainEqual(realVictim);
    expect(g.board[1][1].units).not.toContain(victim);
    expect(g.board[1][1].units).toContain(other);
    expect(g.board[1][1].units).toContainEqual(expect.objectContaining({ name: 'Shoggoth', region: 'underwater', _srcCard: shoggoth }));
    expect(g.decks[1].collection).toEqual([]);
    expect(availableMana(g, 1)).toBe(before - 2);
  });

  it('Elder Ruins keeps both cards and mana when there is no legal submerged cast', async () => {
    const g = world();
    g.board[1][1].site!.name = 'Elder Ruins';
    const victim = add(g, 'Would-be sacrifice', 1, 1, 1);
    g.decks[1].collection = [{ id: 'shoggoth', kind: 'Unit', name: 'Shoggoth', element: 'Water', submerge: true, threshold: {}, cost: 2, spellcaster: undefined }];
    const before = availableMana(g, 1);
    expect(await activateElderRuins(g, 1, 1, 1)).toBe(false);
    expect(availableMana(g, 1)).toBe(before);
    expect(g.board[1][1].units).toContain(victim);
    expect(g.decks[1].collection).toHaveLength(1);
  });

  it('Fields of Phyxis only silences directly in front, and printed Silence or Disable on the source turns it off', () => {
    const g = world();
    g.board[2][1].site!.name = 'Fields of Phyxis';
    expect(siteAbilitiesSuppressedAt(g, 1, 1)).toBe(true);
    expect(siteAbilitiesSuppressedAt(g, 2, 1)).toBe(false);
    acid(g, 1, 2);
    expect(siteAbilitiesSuppressedAt(g, 1, 1)).toBe(false);
    g.auras = [];
    // The normal disabled-site marker is independent of aura-based Silence.
    const legion = add(g, 'Hibernal Legion', 2, 2, 2);
    Object.assign(g.board[2][1].site!, { _hibernalFrozenBy: [{ sourceId: legion.id }] });
    expect(siteAbilitiesSuppressedAt(g, 1, 1)).toBe(false);
  });

  it.each([1, 2] as const)('facing Fields of Phyxis preserve the earlier placed effect for P%s', earlier => {
    const g = world();
    const place = (pid: PlayerId) => forcePlaceSite(g, pid, 1, pid === 1 ? 2 : 1,
      { id: `fields-${pid}`, kind: 'Site', name: 'Fields of Phyxis', elements: ['Air'] }, 'Test', undefined, true);
    place(earlier); place(earlier === 1 ? 2 : 1);
    expect(siteAbilitiesSuppressedAt(g, 1, 2)).toBe(earlier === 2);
    expect(siteAbilitiesSuppressedAt(g, 1, 1)).toBe(earlier === 1);
  });

  it('Emberleaf Dryad must play the physical Atlas top when adjacent Rubble is legal', async () => {
    const g = world();
    const rubble = g.board[1][2].site!;
    Object.assign(rubble, { name: 'Rubble', rubble: true, controller: null });
    const dryad = add(g, 'Emberleaf Dryad', 1, 1, 1);
    const top: Extract<Card, { kind: 'Site' }> = { id: 'top', kind: 'Site', name: 'Pond', elements: ['Water'] };
    g.decks[1].atlas = [top];
    await resolveReleasedMinionGenesis(g, dryad, async (_pid, req) => {
      expect(req.allowCancel).toBe(false);
      return null;
    });
    expect(g.board[1][2].site).toMatchObject({ name: 'Pond', _srcCard: top });
    expect(g.decks[1].atlas).toEqual([]);
  });

  it('Emberleaf Dryad does not discard an unplayable Edge of the World when no Rubble borders void', async () => {
    const g = world();
    Object.assign(g.board[1][2].site!, { name: 'Rubble', rubble: true, controller: null });
    const dryad = add(g, 'Emberleaf Dryad', 1, 1, 1);
    const top: Extract<Card, { kind: 'Site' }> = { id: 'edge', kind: 'Site', name: 'Edge of the World', elements: ['Air'] };
    g.decks[1].atlas = [top];
    await resolveReleasedMinionGenesis(g, dryad, async () => { throw new Error('No legal choices'); });
    expect(g.decks[1].atlas).toEqual([top]);
    expect(g.board[1][2].site!.rubble).toBe(true);
  });

  it('Earl ignores an Ordinary physical site, aura and artifact but not an Elite site', () => {
    const g = world();
    const earl = add(g, 'Earl of the Ivory Towers', 1, 1, 1);
    const ordinary = g.board[1][1].site!;
    ordinary.rarity = 'Ordinary';
    const art: Artifact = { id: 'ordinary-art', kind: 'Artifact', name: 'Test Artifact', owner: 2, player: 2, x: 1, y: 1, region: 'surface' };
    Object.assign(art, { _srcCard: { rarity: 'Ordinary' } });
    acid(g, 2, 2);
    const aura = g.auras[0];
    (g as any)._pendingAuraCards = { [aura.id]: { owner: 2, card: { rarity: 'Ordinary' } } };
    damageUnit(g, earl, 2, { sourceSite: ordinary });
    damageUnit(g, earl, 2, { sourceAura: aura });
    damageUnit(g, earl, 2, { sourceArtifact: art, sourceUnit: g.avatars[2] });
    expect(earl.damage).toBe(0);
    ordinary.rarity = 'Elite';
    damageUnit(g, earl, 2, { sourceSite: ordinary });
    expect(earl.damage).toBe(2);
  });

  it.each([false, true])('Fourberie Knot filters the high-power Lethal strike out of a simultaneous pool (first strike=%s)', first => {
    const g = world();
    const bearer = add(g, 'Knot bearer', 1, 1, 1);
    const giant = add(g, 'Lethal giant', 2, 1, 1);
    const weak = add(g, 'Weak defender', 2, 1, 1);
    bearer.atk = 1;
    giant.power = 4;
    giant.lethal = true;
    weak.power = 2;
    if (first) {
      (g as any)._strikeFirstThisTurn = { 2: g.turnNumber };
    }
    const knot: Artifact = { id: 'knot', name: 'Fourberie Knot', kind: 'Artifact', player: 1, owner: 1, carriedBy: bearer.id, x: 1, y: 1, region: 'surface' };
    g.artifacts.push(knot);
    bearer.carrying.push(knot.id);
    fight(g, bearer, [giant, weak], true);
    expect(g.board[1][1].units).toContain(bearer);
    expect(bearer.damage).toBe(2);
    expect(g.log.join(' ')).toContain("Fourberie Knot negates Lethal giant's strike damage");
  });

  it('Falling Star permits an oversized landing partially outside the aura; only the selected affected site takes the impact', async () => {
    const g = world();
    const physical = { id: 'star-physical', kind: 'AuraCard' as const, name: 'Falling Star', cost: 4, element: 'Air' as const, threshold: {} };
    const aura = { id: 'star', kind: 'Aura' as const, name: 'Falling Star', player: 1 as const, element: 'Air' as const, cost: 4,
      threshold: {}, shape: '2x2' as const, anchor: { x: 1, y: 1 }, _fallingStarTurns: 1 };
    g.auras.push(aura);
    (g as any)._pendingAuraCards = { [aura.id]: { owner: 1, card: physical } };
    const victim = add(g, 'Selected impact victim', 2, 1, 1);
    victim.power = 1;
    const other = add(g, 'Outside the chosen impact', 2, 2, 2);
    other.power = 1;
    const giant: Extract<Card, { kind: 'Unit' }> = {
      id: 'giant', name: 'Mountain Giant', kind: 'Unit', cost: 20, threshold: { Earth: 30 }, spellcaster: undefined,
      element: 'Earth', size2x2: true, power: 8,
    };
    g.handSpells[1] = [giant];
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') return;
      expect(g.auras).toContain(aura);
      expect(g.cemetery[1]).not.toContainEqual(physical);
      req.resolve(String(req.message).includes('oversized') ? { x: 0, y: 0 } : giant.id);
    }, async () => {
      endTurnForTest(g);
      await vi.waitFor(() => expect(g.turn).toBe(2));
    });
    expect(g.board[0][0].units).toContainEqual(expect.objectContaining({ name: 'Mountain Giant', _srcCard: giant }));
    expect(g.board[1][1].units).not.toContain(victim);
    expect(g.board[2][2].units).toContain(other);
    expect(g.auras).not.toContain(aura);
    expect(g.cemetery[1]).toContainEqual(physical);
  });

  it('Feign Death executes Muddy Pigs’ shared Deathrite without killing or copying the minion', async () => {
    const g = world();
    g.avatars[1].life = 10;
    const pig = add(g, 'Muddy Pigs', 1, 1, 1);
    const draw: Extract<Card, { kind: 'Spell' }> = { id: 'drawn', name: 'Drawn spell', kind: 'Spell', cost: 1, element: 'Water', threshold: {} };
    g.decks[1].spellbook = [draw];
    const cast: Extract<Card, { kind: 'Spell' }> = { ...draw, id: 'feign', name: 'Feign Death' };
    expect(await runSpell(g, 1, cast, { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(g.avatars[1].life).toBe(13);
    expect(g.board[1][1].units).toEqual([pig]);
    expect(pig.stealth).toBe(true);
    expect(g.cemetery[1]).toEqual([]);
    expect(g.handSpells[1]).toEqual([draw]);
  });

  it('Feign Death does not retarget another minion after the exact chosen ally leaves', async () => {
    const g = world();
    const chosen = add(g, 'Chosen ally', 1, 1, 1);
    const other = add(g, 'Other ally', 1, 1, 1);
    const cast: Extract<Card, { kind: 'Spell' }> = { id: 'feign', name: 'Feign Death', kind: 'Spell', cost: 3, element: 'Water', threshold: {} };
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') return;
      g.board[1][1].units = [other];
      req.resolve(chosen.id);
    }, async () => expect(await runSpell(g, 1, cast, { kind: 'click', x: 1, y: 1 })).toBe(false));
    expect(other.stealth ?? false).toBe(false);
    expect(g.handSpells[1]).toEqual([]);
  });

  it('Michael must step, then resolves actual simultaneous strikes against each enemy without counters', async () => {
    const g = world();
    const michael = add(g, 'Archangel Michael', 1, 1, 1);
    michael.power = 4;
    const enemy = add(g, 'High power enemy', 2, 2, 1);
    const secondEnemy = add(g, 'Other enemy', 2, 2, 1);
    const oldEnemy = add(g, 'Left behind', 2, 1, 1);
    const ally = add(g, 'Excluded ally', 1, 2, 1);
    const arbalest: Artifact = { id: 'bow', name: 'Peacemaker Arbalest', kind: 'Artifact', player: 1, owner: 1,
      x: 1, y: 1, region: 'surface', carriedBy: michael.id };
    g.artifacts = [arbalest];
    michael.carrying.push(arbalest.id);
    enemy.subTypes = ['Monster'];
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') return;
      expect(req.allowCancel).toBe(false);
      req.resolve(req.options.find(option => (option.value as { x: number; y: number }).x === 2 &&
        (option.value as { x: number; y: number }).y === 1)!.value);
    }, () => resolveArchangelMichaelGenesis(g, 1, michael.id));
    expect(michael).toMatchObject({ x: 2, y: 1, damage: 0, tapped: false });
    expect(enemy.damage).toBe(5);
    expect(secondEnemy.damage).toBe(4);
    expect(oldEnemy.damage).toBe(0);
    expect(ally.damage).toBe(0);
  });

  it('Flame of the First Ones tracks physical sites where a carried path actually ends, not pickups or intermediate steps', async () => {
    const g = world();
    const carrier = add(g, 'Carrier', 1, 1, 1);
    carrier.movementPlus = 1;
    g.avatars[1].life = 12;
    const flame: Artifact = { id: 'flame', name: 'Flame of the First Ones', kind: 'Artifact',
      player: null, owner: 1, x: 1, y: 1, region: 'surface', carriedBy: null };
    g.artifacts.push(flame);
    g.board[1][1].artifacts.push(flame);
    await pickUpArtifacts(g, 1, carrier.id);
    expect(flame.carriedBy).toBe(carrier.id);
    expect(g.avatars[2].life).toBe(20);
    expect(moveAlongBasicMovementPath(g, carrier, { x: 3, y: 1, region: 'surface' }).reached).toBe(true);
    expect(g.avatars[1].life).toBe(13);
    expect(g.avatars[2].life).toBe(19);
    expect(moveAlongBasicMovementPath(g, carrier, { x: 2, y: 1, region: 'surface' }).reached).toBe(true);
    expect(g.avatars[2].life).toBe(18);
    expect(moveAlongBasicMovementPath(g, carrier, { x: 3, y: 1, region: 'surface' }).reached).toBe(true);
    expect(g.avatars[2].life).toBe(18);
  });

  it('Awakened Mummies enter already underground without a movement event and cannot select water for summoning', () => {
    const g = world();
    const card: Extract<Card, { kind: 'Unit' }> = {
      id: 'printed-mummies', name: 'Awakened Mummies', kind: 'Unit', cost: 1, element: 'Fire', power: 3,
      threshold: {}, spellcaster: undefined,
    };
    const mummies = add(g, card.name, 1, 1, 1);
    water(g, 2, 1);
    expect(canSummonHere(g, 1, 2, 1, 'surface', card)).toBe(false);
    expect(canSummonHere(g, 1, 1, 1, 'surface', card)).toBe(true);
    handleUnitSummoned(g, 1, mummies, card);
    expect(mummies).toMatchObject({ region: 'underground', _awakenedBurrow: true });
    expect(g.log.join(' ')).toContain('Awakened Mummies are summoned burrowed safely');
    expect(g.log.join(' ')).not.toContain('Awakened Mummies moves');
  });
});
