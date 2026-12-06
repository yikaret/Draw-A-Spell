import { describe, expect, it, vi } from 'vitest';
import {
  activateDoctorDemetrius, availableMana, beginCastFromHand, beginTurnForTest, canSummonHere, damageUnit, destroyArtifact,
  dormantMonstrosityAdjacentUnitCount, grantWard, moveUnitTo, playUnitFromHand, processDoomsdayDevicesAtEndOfTurn,
  resolveDreadwingGenesis, resolveMoveAndAttack, resolvePendingPlayOnCell, runPlacedSiteGenesisForTest,
  startGameForTest, withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
});
const magic = (name: string, cost = 1): Extract<Card, { kind: 'Spell' }> => ({
  id: `spell-${name}`, kind: 'Spell', name, cost, element: 'Earth', threshold: {},
});
const minionCard = (name: string, more: Partial<Extract<Card, { kind: 'Unit' }>> = {}): Extract<Card, { kind: 'Unit' }> => ({
  id: `card-${name}`, kind: 'Unit', name, element: 'Earth', power: 10, threshold: {}, cost: 3,
  spellcaster: undefined, ...more,
});

function setup(): Game {
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main';
  g.turn = 1;
  g.turnNumber = 3;
  g.firstTurnSiteLock = { 1: false, 2: false };
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { type: 'Site', id: `site-${x}-${y}`, name: 'Valley', isWater: false, controller: 1, elements: ['Earth'] };
  }
  return g;
}

function token(g: Game, name: string, x: number, y: number, opts: Partial<Token> = {}) {
  const u: Token = {
    id: name, name, x, y, player: 1, kind: 'Token', region: 'surface', element: 'Earth', tapped: false,
    damage: 0, power: 30, carrying: [], ...opts,
  };
  g.board[y][x].units.push(u);
  return u;
}

function addArtifact(g: Game, a: Artifact): Artifact {
  g.artifacts.push(a);
  if (!a.carriedBy) g.board[a.y][a.x].artifacts.push(a);
  return a;
}

function placeAvatar(g: Game, pid: 1 | 2, x: number, y: number) {
  const av = g.avatars[pid];
  g.board[av.y][av.x].units = g.board[av.y][av.x].units.filter(unit => unit.id !== av.id);
  Object.assign(av, { x, y, region: 'surface' });
  g.board[y][x].units.push(av);
  return av;
}

describe('Phase 3: late-catalog targets, summons and combat', () => {
  it.each([0, 17])('Divine Intervention sets life %s to exactly one rather than healing', async life => {
    const g = setup();
    Object.assign(g.avatars[1], { life, deathsDoor: life === 0 });
    g.protectedDD[1] = life === 0;
    expect(await runSpell(g, 1, magic('Divine Intervention'), { kind: 'immediate' })).toBe(true);
    expect(g.avatars[1]).toMatchObject({ life: 1, deathsDoor: false });
    expect(g.protectedDD[1]).toBe(false);
  });

  it('Doctor Demetrius can Ward either side, but not an Evil or diagonal minion, and can do so once', async () => {
    const g = setup();
    const doctor = token(g, 'Doctor Demetrius', 1, 1);
    const recipient = token(g, 'Enemy mortal', 1, 0, { player: 2, subTypes: ['Mortal'] });
    token(g, 'Demon', 1, 2, { player: 2, subTypes: ['Demon', 'Evil'] });
    token(g, 'Diagonal', 0, 0);
    const secondRecipient = token(g, 'Ally', 0, 1);
    await withModalQueueForTest(req => {
      if (req.kind === 'single') {
        expect(req.options.map(opt => opt.value).sort()).toEqual([recipient.id, secondRecipient.id].sort());
        req.resolve(recipient.id);
      }
    }, async () => expect(await activateDoctorDemetrius(g, 1, doctor.id)).toBe(true));
    expect(recipient).toHaveProperty('_ward', 1);
    expect(await activateDoctorDemetrius(g, 1, doctor.id)).toBe(false);
    expect(doctor.tapped).toBe(false);
  });

  it('Divine Lance breaks the selected Ward and deals one damage packet at both depths', async () => {
    const g = setup();
    const keep = token(g, 'Keep Ward', 1, 0);
    const spend = token(g, 'Spend Ward', 1, 2);
    grantWard(keep, 1, g);
    grantWard(spend, 1, g);
    const above = token(g, 'Surface enemy', 1, 1, { player: 2 });
    const below = token(g, 'Buried enemy', 1, 1, { player: 2, region: 'underground', burrowing: true });
    const avatarHere = placeAvatar(g, 2, 1, 1);
    await withModalQueueForTest(req => {
      expect(req.kind).toBe('multi');
      if (req.kind === 'multi') req.resolve([req.options.find(opt => opt.label === spend.name)!.value]);
    }, () => runSpell(g, 1, magic('Divine Lance'), { kind: 'click', x: 1, y: 1 }));
    expect(above.damage).toBe(2);
    expect(below.damage).toBe(2);
    expect(avatarHere.life).toBe(20);
    expect(keep).toHaveProperty('_ward', 1);
    expect((spend as Token & { _ward?: number })._ward ?? 0).toBe(0);
  });

  it('Dredge surfaces minions and loose artifacts and only creates two non-card Skeleton tokens', async () => {
    const g = setup();
    Object.assign(g.board[1][1].site!, { isWater: true, floodedByPid: 1 });
    const fish = token(g, 'Bottom fish', 1, 1, { player: 2, region: 'underwater', submerge: true });
    const item = addArtifact(g, { id: 'loose', name: 'Loose treasure', kind: 'Artifact', owner: 2, player: null,
      x: 1, y: 1, region: 'underwater', carriedBy: null });
    expect(await runSpell(g, 1, magic('Dredge'), { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(fish.region).toBe('surface');
    expect(item.region).toBe('surface');
    const skeletons = g.board[1][1].units.filter(u => u.name === 'Skeleton');
    expect(skeletons).toHaveLength(2);
    for (const skeleton of skeletons) damageUnit(g, skeleton, 10, { isDamage: true });
    expect(g.cemetery[1]).toEqual([]);
  });

  it('Dredge cannot announce or pay for a land target', async () => {
    const g = setup();
    const card = magic('Dredge');
    g.handSpells[1].push(card);
    const mana = availableMana(g, 1);
    await withModalQueueForTest(req => { throw new Error(`Unexpected prompt ${req.title}`); }, async () => {
      await beginCastFromHand(g, 1, card.id);
      await resolvePendingPlayOnCell(g, 1, 1);
    });
    expect(g.handSpells[1]).toContain(card);
    expect(availableMana(g, 1)).toBe(mana);
    expect(g.log).toContain('Dredge must target a legal water site.');
  });

  async function declare(g: Game, attacker: Token, x: number, y: number, targetId: string) {
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') req.resolve(req.title !== 'Defend');
      else if (req.kind === 'single') req.resolve(req.options.find(opt => opt.label.includes('Attack Site'))?.value ?? null);
      else if (req.kind === 'multi') req.resolve([]);
    }, () => resolveMoveAndAttack(g, 1, attacker.id, { x, y, region: attacker.region }, { preferredTargetUnitId: targetId }));
  }

  async function summon(g: Game, card: Extract<Card, { kind: 'Unit' }>, x: number, y: number, region: Token['region']) {
    (g as Game & { _pendingUnitMode: unknown })._pendingUnitMode = { pid: 1, cardId: card.id, region, source: 'hand' };
    await withModalQueueForTest(req => { if (req.kind === 'confirm') req.resolve(true); }, () => playUnitFromHand(g, 1, x, y, region));
  }

  it('Dome of Osiros protects minions on either side, but not an Avatar or against a spell', async () => {
    const g = setup();
    const tile = g.board[1][1];
    Object.assign(tile.site!, { name: 'Dome of Osiros', rarity: 'Unique', domeShielded: true });
    const attacker = token(g, 'Raider', 1, 2, { power: 3 });
    const surface = token(g, 'Guest', 1, 1, { player: 2 });
    const buried = token(g, 'Buried guest', 1, 1, { player: 2, region: 'underground', burrowing: true });
    const mole = token(g, 'Mole', 1, 2, { power: 3, region: 'underground', burrowing: true });
    await declare(g, attacker, 1, 1, surface.id);
    await declare(g, mole, 1, 1, buried.id);
    expect(surface.damage).toBe(0);
    expect(buried.damage).toBe(0);
    const opponent = placeAvatar(g, 2, 1, 1);
    attacker.tapped = false;
    await declare(g, attacker, 1, 1, opponent.id);
    expect(opponent.life).toBe(17);
    expect(await runSpell(g, 1, magic('Armageddon'), { kind: 'immediate' })).toBe(true);
    expect(tile.site?.rubble).toBe(true);
  });

  it('allows the attack when the Dome’s printed ability is silenced', async () => {
    const g = setup();
    g.board[1][1].site!.name = 'Dome of Osiros';
    (g as Game & { _leadworksSilence: unknown })._leadworksSilence = [{ x: 1, y: 1, expiresOnPid: 1 }];
    const attacker = token(g, 'Raider', 1, 2, { power: 3 });
    const guest = token(g, 'Guest', 1, 1, { player: 2 });
    await declare(g, attacker, 1, 1, guest.id);
    expect(guest.damage).toBe(3);
  });

  it.each([[0, 1, 2, true], [0, 0, 2, false], [1, 1, 1, false]] as const)(
    'applies Dread Thicket only when the final step leaves its square (from %s, thicket %s, target %s)', async (start, thicket, end, protectedAttack) => {
      const g = setup();
      g.board[1][thicket].site!.name = 'Dread Thicket';
      const attacker = token(g, 'Raider', start, 1, { power: 3, movementPlus: 1 });
      const defender = token(g, 'Guard', end, 1, { player: 2, power: 1 });
      await declare(g, attacker, end, 1, defender.id);
      expect(defender.damage).toBe(3);
      expect(g.log.some(line => line.startsWith('Dread Thicket shrouds'))).toBe(protectedAttack);
    },
  );

  it('recognizes allied sub-surface casting permission and the normal Inn discount, but not while Silenced', async () => {
    const g = setup();
    const inn = g.board[1][1].site!;
    Object.assign(inn, { name: 'Donnybrook Inn', controller: 2 });
    const card = minionCard('Burrowing traveler', { burrowing: true });
    expect(canSummonHere(g, 1, 1, 1, 'underground', card)).toBe(true);
    g.handSpells[1].push(card);
    const mana = availableMana(g, 1);
    await summon(g, card, 1, 1, 'underground');
    expect(availableMana(g, 1)).toBe(mana - (card.cost - 1));
    (g as Game & { _leadworksSilence: unknown })._leadworksSilence = [{ x: 1, y: 1, expiresOnPid: 1 }];
    expect(canSummonHere(g, 1, 1, 1, 'underground', card)).toBe(false);
    expect(canSummonHere(g, 1, 1, 1, 'surface', card)).toBe(false);
  });

  it.each([true, false])('only an active Dragonlord’s Lair waives threshold and discounts (silenced=%s)', async silenced => {
    const g = setup();
    g.board[1][1].site!.name = "Dragonlord's Lair";
    if (silenced) (g as Game & { _leadworksSilence: unknown })._leadworksSilence = [{ x: 1, y: 1, expiresOnPid: 1 }];
    const card = minionCard('Rival Dragon', { subTypes: ['Dragon'], threshold: { Fire: 2 } });
    g.handSpells[1].push(card);
    const mana = availableMana(g, 1);
    await summon(g, card, 1, 1, 'surface');
    expect(availableMana(g, 1)).toBe(mana - (silenced ? 0 : card.cost - 1));
    expect(g.handSpells[1].includes(card)).toBe(silenced);
  });

  it('counts the occupied corner void and orthogonal squares but not diagonals for Dormant Monstrosity', async () => {
    const g = setup();
    g.board[0][0].site = null;
    token(g, 'In the void', 0, 0, { region: 'void', voidwalk: true });
    token(g, 'Underground adjacent', 1, 0, { region: 'underground', burrowing: true });
    token(g, 'Diagonal decoy', 1, 1);
    const card = minionCard('Dormant Monstrosity', { voidwalk: true, cost: availableMana(g, 1) + 4 });
    expect(dormantMonstrosityAdjacentUnitCount(g, 0, 0)).toBe(2);
    g.handSpells[1].push(card);
    await summon(g, card, 0, 0, 'void');
    expect(availableMana(g, 1)).toBe(0);
    expect(g.board[0][0].units.map(unit => unit.name)).toContain(card.name);
  });

  it('detonates from the living bearer’s actual region and routes the physical Doomsday Device card to its owner', () => {
    const g = setup();
    const bearer = token(g, 'Flooded bearer', 2, 1, { region: 'underwater', submerge: true });
    const close = token(g, 'Adjacent', 2, 2, { region: 'underwater', submerge: true });
    const diagonal = token(g, 'Diagonal', 3, 2, { region: 'underwater', submerge: true });
    const upper = token(g, 'Overhead', 2, 1);
    const card: Extract<Card, { kind: 'ArtifactCard' }> = { kind: 'ArtifactCard', id: 'real-device', name: 'Doomsday Device', cost: 4 };
    const device = addArtifact(g, { id: 'device', kind: 'Artifact', name: card.name, x: 0, y: 0, owner: 2, player: 1,
      region: 'surface', carriedBy: bearer.id, ...{ _srcCard: card, _ddCounters: 2 } });
    bearer.carrying.push(device.id);
    processDoomsdayDevicesAtEndOfTurn(g);
    expect(bearer.damage).toBe(0);
    g.turn = 2;
    processDoomsdayDevicesAtEndOfTurn(g);
    expect([bearer.damage, close.damage, diagonal.damage, upper.damage]).toEqual([20, 8, 4, 0]);
    expect(g.cemetery[2]).toContainEqual(card);
    expect(bearer.carrying).not.toContain(device.id);
    expect(g.artifacts).not.toContain(device);
  });

  it('Doomsday Prophet affects itself but does not double a strike or a silenced prophet’s damage', () => {
    const g = setup();
    const prophet = token(g, 'Doomsday Prophet', 1, 1);
    const adjacent = token(g, 'Neighbor', 1, 2);
    damageUnit(g, prophet, 1, { isDamage: true });
    damageUnit(g, adjacent, 1, { isDamage: true, isRangedStrike: false });
    expect(prophet.damage).toBe(2);
    expect(adjacent.damage).toBe(1);
    (g as Game & { _tempSilencedUnits: Record<string, number> })._tempSilencedUnits = { [prophet.id]: g.turnNumber };
    damageUnit(g, adjacent, 1, { isDamage: true });
    expect(adjacent.damage).toBe(2);
  });

  it('Dozmary Pool moves the physical hand artifact directly underwater and preserves its identity', async () => {
    const g = setup();
    for (const [x, y] of [[0, 1], [1, 0], [1, 1]]) {
      Object.assign(g.board[y][x].site!, { elements: ['Water'], isWater: true, floodedByPid: 1 });
    }
    g.board[1][1].site!.name = 'Dozmary Pool';
    const source: Extract<Card, { kind: 'Site' }> = {
      id: 'pool', kind: 'Site', name: 'Dozmary Pool', elements: ['Water'],
      text: '(W)(W)(W) — Genesis → You may submerge an artifact from your hand here.',
    };
    const card: Extract<Card, { kind: 'ArtifactCard' }> = { kind: 'ArtifactCard', id: 'pool-device', name: 'Doomsday Device', cost: 4 };
    g.handSpells[1].push(card);
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') req.resolve(true);
      else if (req.kind === 'single') req.resolve(req.options[0].value);
    }, async () => {
      runPlacedSiteGenesisForTest(g, 1, 1, 1, source);
      await vi.waitFor(() => expect(g.artifacts).toHaveLength(1));
    });
    expect(g.artifacts[0]).toMatchObject({ region: 'underwater', _srcCard: card, _ddCounters: 6 });
    expect(g.handSpells[1]).toEqual([]);
    expect(destroyArtifact(g, g.artifacts[0])).toBe(true);
    expect(g.cemetery[1]).toContainEqual(card);
  });

  it('avoids retriggering flipped Druid thorns when surfacing at the same site', () => {
    const g = setup();
    const druid = placeAvatar(g, 1, 2, 2);
    Object.assign(druid, { name: 'Druid', _flipped: true });
    Object.assign(g.board[1][2].site!, { isWater: true, floodedByPid: 1 });
    const visitor = token(g, 'Visitor', 2, 1, { player: 2, region: 'underwater', submerge: true });
    expect(moveUnitTo(g, visitor, 2, 1, 'surface')).toBe(true);
    expect(visitor.damage).toBe(0);
    expect(moveUnitTo(g, visitor, 2, 0, 'surface')).toBe(true);
    expect(moveUnitTo(g, visitor, 2, 1, 'surface')).toBe(true);
    expect(visitor.damage).toBe(1);
  });

  it('Dreadwing discards the controller’s selected physical card even if their hand is reordered', async () => {
    const g = setup();
    const dreadwing = token(g, 'Dreadwing', 0, 0, { player: 2, power: 3 });
    const discard = magic('Chosen discard');
    const keep = magic('Keep');
    g.handSpells[2] = [discard, keep];
    await withModalQueueForTest(req => {
      if (req.kind === 'single') {
        expect(req.pid).toBe(2);
        g.handSpells[2].reverse();
        req.resolve(discard.id);
      }
    }, () => resolveDreadwingGenesis(g, 2, dreadwing.id));
    expect(g.handSpells[2]).toEqual([keep]);
    expect(g.cemetery[2]).toEqual([discard]);
    expect(g.avatars[2].life).toBe(20);
  });

  it('Dreadwing strikes its own Avatar at another site if there is no discard', async () => {
    const g = setup();
    const dreadwing = token(g, 'Dreadwing', 0, 0, { player: 2, power: 3 });
    placeAvatar(g, 2, 3, 0);
    await resolveDreadwingGenesis(g, 2, dreadwing.id);
    expect(g.avatars[2].life).toBe(17);
    expect(g.avatars[1].life).toBe(20);
  });

  it('Dream-Quest may choose an Avatar but cannot put it to sleep', async () => {
    const g = setup();
    const av = placeAvatar(g, 1, 1, 1);
    const alternative = token(g, 'Apprentice Wizard', 1, 1, { spellcaster: true });
    await withModalQueueForTest(req => {
      if (req.kind === 'single') req.resolve(req.options.find(opt => opt.label === av.name)!.value);
    }, () => runSpell(g, 1, magic('Dream-Quest'), { kind: 'click', x: 1, y: 1 }));
    expect(av.tapped).toBe(false);
    expect(av).not.toHaveProperty('_dreamQuestAsleep');
    expect(alternative).not.toHaveProperty('_dreamQuestAsleep');
  });

  it('can search beyond the twentieth Spellbook card without revealing its name or touching the Atlas', async () => {
    const g = setup();
    const wizard = token(g, 'Apprentice Wizard', 1, 1, { spellcaster: true });
    const reward = magic('Hidden reward');
    g.decks[1].spellbook = [...Array.from({ length: 22 }, (_, i) => magic(`Card ${i}`)), reward];
    const site: Extract<Card, { kind: 'Site' }> = { id: 'atlas-stays', name: 'Atlas only', kind: 'Site', elements: [] };
    g.decks[1].atlas = [site];
    expect(await runSpell(g, 1, magic('Dream-Quest'), { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(wizard).toHaveProperty('_dreamQuestAsleep', true);
    expect(wizard.tapped).toBe(false);
    g.turnNumber += 2;
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm' && req.title === 'Dream-Quest') req.resolve(true);
      else if (req.kind === 'single' && req.title === 'Dream-Quest — Search Spellbook') {
        expect(req.options.some(opt => opt.label === site.name)).toBe(false);
        req.resolve(req.options.find(opt => opt.label === reward.name)!.value);
      }
    }, async () => {
      beginTurnForTest(g);
      await vi.waitFor(() => expect(g.handSpells[1]).toContain(reward));
    });
    expect(wizard).not.toHaveProperty('_dreamQuestAsleep');
    expect(g.decks[1].atlas).toEqual([site]);
    expect(g.log.join(' ')).not.toContain(reward.name);
  });
});
