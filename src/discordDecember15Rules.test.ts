import { describe, expect, it } from 'vitest';
import {
  activateAncientDragonfire, activateFrozenHorror, activatePayloadTrebuchet, availableMana, beginCastFromHand,
  damageUnit, destroyArtifact, disableUnitUntilNextTurn, endTurnForTest, grantWard, isMinionDisabledHere,
  playUnitFromHand, resolveDraconianBonekiteBurst, resolveCallOfTheSea, resolveMoveAndAttack,
  pushRollingBoulder, refreshUnitArtifactPassives, resolvePayloadTrebuchetShot, resolveWhirlingBladesClick,
  settleTriggeredWork, startGameForTest, useImposterMask, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Token, type Unit,
} from './App';
import { runSpell } from './abilities/spells';

function board() {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, name: 'Sorcerer', code: 'SORCERER', kind: 'Avatar', element: 'Air', life: 20, power: 1 });
  const g = startGameForTest({
    avatars: { 1: { card: avatar('a') }, 2: { card: avatar('b') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  Object.assign(g, { phase: 'Main', turn: 1, turnNumber: 4, viewRegion: 'surface' });
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { id: 's' + x + y, type: 'Site', name: 'Steppe', controller: 1, elements: ['Earth'], isWater: false };
  }));
  return g;
}

function minion(g: Game, name: string, x: number, y: number, player: PlayerId = 1, extra: Partial<Token> = {}) {
  const id = name + x + y;
  const card: Extract<Card, { kind: 'Unit' }> = {
    kind: 'Unit', id, name, cost: 2, power: 2, element: 'Earth', spellcaster: false, threshold: {},
  };
  const unit: Token & { _srcCard: typeof card; _ownerPid: PlayerId } = {
    ...card, id: 'body-' + id, kind: 'Token', region: 'surface', x, y, player,
    carrying: [], tapped: false, damage: 0, summonedThisTurn: false, _srcCard: card, _ownerPid: player, ...extra,
  };
  g.board[y][x].units.push(unit);
  return unit;
}

function equip(g: Game, name: string, bearer: Unit): Artifact {
  const art: Artifact = { id: name, name, kind: 'Artifact', owner: bearer.player, player: bearer.player,
    x: bearer.x, y: bearer.y, region: bearer.region, carriedBy: bearer.id };
  g.artifacts.push(art); bearer.carrying.push(art.id);
  refreshUnitArtifactPassives(g, bearer);
  return art;
}

describe('Imposter and Tabula Rasa', () => {
  it.each([false, true])('only restores an unbroken mask when the tablet leaves (damaged: %s)', async damaged => {
    const g = board(), av = g.avatars[1];
    av.name = 'Imposter'; av.image = 'original.png';
    g.decks[1].collection = [{ kind: 'Avatar', id: 'armor', name: 'Ironclad', power: 1,
      life: 20, element: 'Earth', code: 'SORCERER', image: 'armor.png' }];
    await useImposterMask({ state: g, pid: 1 });
    expect(av.name).toBe('Ironclad');
    const tablet = equip(g, 'Tabula Rasa', av);
    expect(av).toMatchObject({ name: 'Imposter', image: 'original.png' });
    if (damaged) damageUnit(g, av, 1, { isDamage: true });
    expect(av.life).toBe(damaged ? 19 : 20);
    expect(destroyArtifact(g, tablet)).toBe(true);
    expect(av.name).toBe(damaged ? 'Imposter' : 'Ironclad');
    expect(g.banished[1].map(c => c.id)).toEqual(['armor']);
    damageUnit(g, av, 1, { isDamage: true });
    expect(av.life).toBe(damaged ? 18 : 20);
  });
  it('does not spend mana or a collection card on a blocked mask', async () => {
    const g = board(), av = g.avatars[1];
    av.name = 'Imposter';
    equip(g, 'Tabula Rasa', av);
    g.decks[1].collection = [{ kind: 'Avatar', id: 'druid', name: 'Druid', code: 'DRUID', power: 1, life: 20, element: 'Earth' }];
    const before = availableMana(g, 1);
    await useImposterMask({ state: g, pid: 1 });
    expect(g.decks[1].collection).toHaveLength(1);
    expect(availableMana(g, 1)).toBe(before);
  });
});

describe('Rules questions — December 15', () => {
  it('Court of Equity changes what Animist pays, not the power of the Spirit', async () => {
    const g = board();
    g.avatars[1].name = 'Animist';
    g.board[0][0].site!.name = 'Court of Equity';
    const card: Extract<Card, { kind: 'Spell' }> = { id: 'magic', kind: 'Spell', name: 'Craterize',
      element: 'Earth', threshold: { Earth: 1 }, cost: 8, rarity: 'Elite', spellCode: 'CRATERIZE' };
    g.handSpells[1].push(card);
    const before = availableMana(g, 1);
    await withModalQueueForTest(req => {
      if (req.kind !== 'confirm') throw Error(req.title);
      req.resolve(true);
    }, async () => {
      await beginCastFromHand(g, 1, card.id);
      await playUnitFromHand(g, 1, 0, 1, 'surface');
    });
    expect(g.board[1][0].units[0]).toMatchObject({ name: 'Craterize', power: 8, subTypes: ['Spirit'] });
    expect(availableMana(g, 1)).toBe(before - 9);
  });

  it('lets the attacker split four strike damage 2/2 between an Avatar and a defending War Horse', async () => {
    const g = board(), av = g.avatars[2];
    const attacker = minion(g, 'Challenger', 2, 1, 1, { power: 4 });
    const horse = minion(g, 'War Horse', 1, 0, 2, { power: 3 });
    const split = [av.name, av.name, horse.name, horse.name];
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') return req.resolve(true);
      if (req.kind === 'multi' && req.title === 'Defend') {
        return req.resolve(req.options.filter(o => o.label.startsWith(horse.name)).map(o => o.value));
      }
      if (req.kind === 'single' && req.title === 'Allocate Strike') {
        expect(req.pid).toBe(1);
        const name = split.shift();
        return req.resolve(req.options.find(o => o.label.startsWith(name + ' +1 '))?.value);
      }
      throw Error(req.title);
    }, () => resolveMoveAndAttack(g, 1, attacker.id, { x: av.x, y: av.y, region: av.region }, { preferredTargetUnitId: av.id }));
    expect(split).toEqual([]);
    expect(av.life).toBe(18);
    expect(horse.damage).toBe(2);
  });

  it('rejects a disabled ally before Shapeshift looks at the deck, but allows a forced Pollimorph', async () => {
    const g = board(), ally = minion(g, 'Skeleton', 2, 2);
    disableUnitUntilNextTurn(g, ally, 2, 'Test');
    g.decks[1].spellbook = [{ ...ally._srcCard, id: 'form', name: 'Grizzly Bears' }];
    const click = { kind: 'click' as const, x: 2, y: 2 };
    expect(await runSpell(g, 1, { name: 'Shapeshift' }, click)).toBe(false);
    expect(g.decks[1].spellbook.map(c => c.name)).toEqual(['Grizzly Bears']);
    expect(await runSpell(g, 1, { name: 'Pollimorph' }, { ...click, casterId: g.avatars[1].id })).toBe(true);
    expect(ally.name).toBe('Frog');
    expect(isMinionDisabledHere(g, ally)).toBe(true);
  });

  it('rechecks Disable during a Shapeshift choice without consuming the selected form', async () => {
    const g = board(), ally = minion(g, 'Skeleton', 2, 2);
    const form = { ...ally._srcCard, id: 'form', name: 'Grizzly Bears' };
    g.decks[1].spellbook = [form];
    let offered = false;
    await withModalQueueForTest(q => {
      if (q.kind !== 'single') throw Error(q.title);
      offered = true;
      disableUnitUntilNextTurn(g, ally, 2, 'Test');
      q.resolve(q.options[0].value);
    }, () => runSpell(g, 1, { name: 'Shapeshift' }, { kind: 'click', x: 2, y: 2 }));
    expect(offered).toBe(true);
    expect(ally.name).toBe('Skeleton');
    expect(g.decks[1].spellbook).toEqual([form]);
  });

  it.each(['bearer', 'helper'])('a Trebuchet kill credits Grim Reaper as the %s without granting Lethal to the shot', async role => {
    const g = board();
    const reaper = minion(g, 'Grim Reaper', 0, 1, 1, { lethal: true });
    const other = minion(g, 'Brown Bears', 0, 1);
    const bearer = role === 'bearer' ? reaper : other;
    const trebuchet = equip(g, 'Payload Trebuchet', bearer);
    const ammo = { ...other._srcCard, id: 'ammo' };
    g.handSpells[1] = [ammo];
    const prey = minion(g, 'Muddy Pigs', 3, 1, 2);
    const copy = minion(g, 'Muddy Pigs', 4, 2, 2);
    const survivor = minion(g, 'Ogre Goons', 3, 1, 2, { power: 3 });
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw Error(req.title);
      req.resolve(ammo.id);
    }, () => activatePayloadTrebuchet(g, 1, bearer, trebuchet));
    expect(await settleTriggeredWork(g, () => resolvePayloadTrebuchetShot(g, (g as any)._pendingPayloadTrebuchet, 3, 1))).toBe(true);
    expect(g.banished[2].map(c => c.id).sort()).toEqual([prey._srcCard.id, copy._srcCard.id].sort());
    expect(g.cemetery[2]).toEqual([]);
    expect(g.board[1][3].units).toContain(survivor);
    expect(survivor.damage).toBe(2);
  });

  it('credits each Whirling Blades strike to Grim Reaper', async () => {
    const g = board(), reaper = minion(g, 'Grim Reaper', 1, 1, 1, { lethal: true });
    minion(g, 'Ogre Goons', 2, 1, 2, { power: 5 });
    minion(g, 'Brown Bears', 3, 1, 2, { power: 5 });
    await runSpell(g, 1, { name: 'Whirling Blades' }, { kind: 'click', x: 1, y: 1 });
    await resolveWhirlingBladesClick(g, 2, 1);
    await settleTriggeredWork(g, () => resolveWhirlingBladesClick(g, 3, 1));
    expect(reaper.x).toBe(3);
    expect(g.banished[2].map(c => c.name).sort()).toEqual(['Brown Bears', 'Ogre Goons']);
    expect(g.cemetery[2]).toEqual([]);
  });

  it('allows an enemy at the same location to push a carried Boulder, sparing only the pusher', () => {
    const g = board(), pusher = minion(g, 'Pusher', 1, 1), carrier = minion(g, 'Carrier', 1, 1, 2, { power: 6 });
    const boulder = equip(g, 'Rolling Boulder', carrier);
    expect(pushRollingBoulder(g, 1, pusher.id, boulder.id, 'E')).toBe(true);
    expect(pusher).toMatchObject({ tapped: true, damage: 0 });
    expect(carrier.damage).toBe(4);
    expect(boulder.carriedBy).toBeFalsy();
  });

  it('lets a newly summoned Frozen Horror break Stealth without tapping', () => {
    const g = board(), horror = minion(g, 'Frozen Horror', 1, 1, 1, { stealth: true, summonedThisTurn: true });
    const victim = minion(g, 'Enemy', 2, 2, 2);
    expect(activateFrozenHorror(g, horror)).toBe(true);
    expect(horror.tapped).toBe(false);
    expect(isMinionDisabledHere(g, victim)).toBe(true);
  });

  it.each(['Thin Ice', 'Call of the Sea', 'Wrath of the Sea'])('%s checks the whole group before removing Sister Stefánia', async effect => {
    for (const first of [true, false]) {
      const g = board();
      Object.assign(g.board[1][1].site!, { name: effect === 'Thin Ice' ? effect : 'Lake', isWater: true, elements: ['Water'] });
      const sister = () => grantWard(minion(g, 'Sister Stefánia', 1, 1), 1, g);
      if (first) sister();
      minion(g, 'Coy Nixie', 1, 1, 1, { submerge: true });
      minion(g, 'Sea Witch', 1, 1, 1, { submerge: true });
      if (!first) sister();
      if (effect === 'Thin Ice') endTurnForTest(g);
      else if (effect === 'Call of the Sea') resolveCallOfTheSea(g, 1, 1, 1);
      else await runSpell(g, 1, { name: effect }, { kind: 'immediate' });
      expect(g.cemetery[1].map(c => c.name).sort()).toEqual(['Coy Nixie', 'Sea Witch', 'Sister Stefánia']);
      expect(g.log.filter(line => line.startsWith(effect + ' — ') && line.includes('without Submerge'))).toHaveLength(3);
    }
  });

  it('allows a Bonekite to strike the surface of The Void, but not a bare void', () => {
    const g = board(), dragon = minion(g, 'Draconian Bonekite', 1, 1);
    const target = { x: 2, y: 1, region: 'surface' as const };
    g.board[1][0].site = null;
    expect(resolveDraconianBonekiteBurst(g, dragon.id, { ...target, x: 0 })).toBe(false);
    Object.assign(g.board[1][2].site!, { name: 'The Void', _voidSite: true });
    const victim = minion(g, 'Voidwalker', 2, 1, 2, { voidwalk: true, power: 6 });
    expect(resolveDraconianBonekiteBurst(g, dragon.id, target)).toBe(true);
    expect(victim.damage).toBe(3);
  });

  it.each([true, false])('the site The Void still has two distinct physical locations (flagged: %s)', async flagged => {
    const g = board(), dragon = minion(g, 'Ancient Dragon', 1, 1);
    Object.assign(g.board[1][2].site!, { name: 'The Void', _voidSite: flagged, controller: 2 });
    const top = minion(g, 'Top', 2, 1, 2, { voidwalk: true, power: 20 });
    const below = minion(g, 'Below', 2, 1, 2, { voidwalk: true, burrowing: true, region: 'underground', power: 20 });
    expect(activateAncientDragonfire(g, dragon, 2, 1)).toBe(true);
    expect([top.damage, below.damage]).toEqual([4, 0]);
    await runSpell(g, 1, { name: 'Craterize' }, { kind: 'click', x: 2, y: 1 });
    expect([top.damage, below.damage]).toEqual([14, 10]);
  });
});
