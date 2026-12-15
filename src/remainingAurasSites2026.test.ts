import { describe, expect, it } from 'vitest';
import {
  ancientThawCard, applyAtlanteanFateEffect, artifactIsSilenced, availableMana, banishUnitInstance, beginTurnForTest, capturePermafrostDisables, damageUnit,
  disableUnitUntilNextTurn, hummingHummocksProtects, iceAgeDisablesAt, isMinionDisabledHere,
  moveUnitTo, processReleasedAuraEnd, processReleasedAuraStart, resolveAncientThaw, resolveFrostBreath, restoreEnchantressAnimatedAuras,
  frostBreathPattern, runPlacedSiteGenesisForTest, startGameForTest, unitCanCastFrostBreath,
  unitIsSilenced, neighborsFor, resolveImmediateSpell, siteAbilitiesSuppressedAt, withLiveGameProviderForTest, withModalQueueForTest,
  syncInfusionFactoryAutomata, type Artifact, type Card, type Game, type PlayerId, type Region, type Site, type Token,
} from './App';
import { getSpellAbility, runSpell } from './abilities/spells';
import { getAvatarAbility } from './abilities/avatars';
import { trackAuraSourceCard } from './aura.helpers';

type UnitCard = Extract<Card, { kind: 'Unit' }>;
function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1 });
  const g = startGameForTest({ avatars: { 1: { card: avatar('a') }, 2: { card: avatar('b') } }, decks: { 1: { atlas: [], spellbook: [], collection: [] }, 2: { atlas: [], spellbook: [], collection: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 1;
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) g.board[y][x].site = site(`s-${x}-${y}`);
  return g;
}
function site(name: string, controller: PlayerId = 1): Site {
  return { id: name, type: 'Site', name, controller, elements: ['Water'], isWater: true };
}
function card(name = 'Test Beast', changes: Partial<UnitCard> = {}): UnitCard {
  return { id: name, kind: 'Unit', name, element: 'Water', cost: 3, threshold: { Water: 1 }, power: 10, atk: 10, def: 10, spellcaster: false, subTypes: ['Beast'], setName: 'Alpha', setCode: 'ALP', ...changes };
}
function unit(g: Game, x: number, y: number, changes: Partial<Token> = {}, source = card()): Token {
  const token: Token = { ...source, id: `u-${x}-${y}-${g.board[y][x].units.length}`, kind: 'Token', player: 2, x, y, region: 'surface', tapped: false, carrying: [], damage: 0, summonedThisTurn: false, ...changes };
  (token as any)._srcCard = source; g.board[y][x].units.push(token); return token;
}
function aura(g: Game, name: string, x = 1, y = 1, player: PlayerId = 1) {
  const entry: Game['auras'][number] = { id: `aura-${name}`, kind: 'Aura', name, player, cost: 6, threshold: {}, element: 'Water', shape: name === 'Rite of Eruption' ? 'single' : '2x2', anchor: { x, y } };
  g.auras.push(entry); return entry;
}
async function animateAura(g: Game, entry: Game['auras'][number]) {
  g.avatars[1].name = 'Enchantress';
  const magic: Extract<Card, { kind: 'Spell' }> = { id: 'animate-aura', kind: 'Spell', name: 'Zap!', element: 'Air', cost: 0, threshold: {} };
  await withLiveGameProviderForTest(g, () => withModalQueueForTest(request => {
    if (request.title !== 'Enchantress') throw new Error(request.title);
    if (request.kind === 'confirm') request.resolve(true);
    else if (request.kind === 'single') request.resolve(g.auras.indexOf(entry));
    else throw new Error(request.kind);
  }, () => getAvatarAbility('Enchantress')!.beforeCardResolve!({ state: g, pid: 1 }, magic)));
  expect(g.auras).not.toContain(entry);
  return g.board[entry.anchor.y][entry.anchor.x].units.find((u): u is Token => u.kind === 'Token' && u.name === entry.name)!;
}
function artifact(g: Game, x: number, y: number, name = 'Test artifact'): Artifact {
  const art: Artifact = { id: name, kind: 'Artifact', name, player: 1, owner: 1, x, y, region: 'surface' };
  g.artifacts.push(art); g.board[y][x].artifacts.push(art); return art;
}

describe('Frost Breath', () => {
  it('implements the printed cone and cardinal rotations without changing the caster square', () => {
    expect(frostBreathPattern()).toEqual([{ dx: 0, dy: -1, damage: 2 }, { dx: -1, dy: -1, damage: 1 }, { dx: 1, dy: -1, damage: 1 }, { dx: 0, dy: -2, damage: 1 }]);
    expect(frostBreathPattern(1)[0]).toEqual({ dx: 1, dy: 0, damage: 2 });
    expect(frostBreathPattern(4)).toEqual(frostBreathPattern());
    expect(getSpellAbility('FROST_BREATH')?.targeting).toBe('none');
  });
  it('allows Beasts and Spirits without Spellcaster but not arbitrary minions, Silence or disable', () => {
    const g = setup(), beast = unit(g, 2, 2, { player: 1 });
    expect(unitCanCastFrostBreath(g, beast, 1)).toBe(true);
    const spirit = unit(g, 2, 2, { player: 1, subTypes: ['Spirit'] }, card('Spirit', { subTypes: ['Spirit'] }));
    expect(unitCanCastFrostBreath(g, spirit, 1)).toBe(true);
    const mortal = unit(g, 2, 2, { player: 1, subTypes: ['Mortal'] }, card('Mortal', { subTypes: ['Mortal'] }));
    expect(unitCanCastFrostBreath(g, mortal, 1)).toBe(false);
    (g as any)._tempSilencedUnits = { [beast.id]: 1 }; expect(unitCanCastFrostBreath(g, beast, 1)).toBe(false);
    disableUnitUntilNextTurn(g, spirit, 1, 'Test'); expect(unitCanCastFrostBreath(g, spirit, 1)).toBe(false);
  });
  it('damages and disables every cone unit including allies, but respects regions and next-turn expiry', () => {
    const g = setup(), caster = unit(g, 2, 2, { player: 1, tapped: true, summonedThisTurn: true });
    const center = unit(g, 2, 1), ally = unit(g, 1, 1, { player: 1 }), far = unit(g, 2, 0), outside = unit(g, 3, 2);
    const underwater = unit(g, 2, 1, { region: 'underwater', submerge: true });
    expect(resolveFrostBreath(g, 1, caster.id)).toBe(true);
    expect(center.damage).toBe(2); expect(ally.damage).toBe(1); expect(far.damage).toBe(1);
    expect(outside.damage).toBe(0); expect(underwater.damage).toBe(0); expect(caster.damage).toBe(0);
    expect(isMinionDisabledHere(g, center)).toBe(true);
    g.turn = 2; g.turnNumber = 2; beginTurnForTest(g); expect(isMinionDisabledHere(g, center)).toBe(true);
    g.turn = 1; g.turnNumber = 3; beginTurnForTest(g); expect(isMinionDisabledHere(g, center)).toBe(false);
  });
  it('allows partially off-board cones and does not disable immutable minions or Avatars', () => {
    const g = setup(), caster = unit(g, 0, 1, { player: 1 });
    const monks = unit(g, 1, 0, {}, card('Monks of Kobalsa', { text: "Can't be modified." }));
    expect(resolveFrostBreath(g, 1, caster.id)).toBe(true);
    expect(monks.damage).toBe(1); expect(isMinionDisabledHere(g, monks)).toBe(false);
    expect(isMinionDisabledHere(g, g.avatars[2])).toBe(false);
  });
  it('casts through the real hand pipeline with a non-Spellcaster Beast, paying once and choosing a useful cone', async () => {
    const g = setup(); (g as any)._cpuPlayerIds = [1];
    const caster = unit(g, 2, 2, { player: 1, tapped: true, summonedThisTurn: true });
    const enemy = unit(g, 2, 1), side = unit(g, 1, 1);
    const spell: Extract<Card, { kind: 'Spell' }> = { id: 'frost-breath-card', kind: 'Spell', name: 'Frost Breath', spellCode: 'FROST_BREATH', element: 'Water', cost: 4, threshold: { Water: 2 } };
    g.handSpells[1] = [spell]; const before = availableMana(g, 1);
    await withLiveGameProviderForTest(g, () => resolveImmediateSpell(g, 1, spell, { forcedCaster: caster }));
    expect(enemy.damage).toBe(2); expect(side.damage).toBe(1); expect(availableMana(g, 1)).toBe(before - 4);
    expect(g.handSpells[1]).toHaveLength(0); expect(g.cemetery[1].some(c => c.id === spell.id)).toBe(true);
    expect(caster.tapped).toBe(true);
  });
});

describe('Ancient Thaw', () => {
  it('requires actual Alpha Beast printing metadata and uses Alpha Polar Bears cost and power', () => {
    expect(ancientThawCard(card('Beast', { setName: 'Beta', setCode: 'BET' }))).toBeNull();
    expect(ancientThawCard(card('Mortal', { subTypes: ['Mortal'] }))).toBeNull();
    const original = card('Polar Bears', { cost: 4, power: 4, atk: 4, def: 4 });
    expect(ancientThawCard(original)).toMatchObject({ cost: 2, power: 2, atk: 2, def: 2 });
    expect(original.cost).toBe(4);
  });
  it('casts the chosen collection card for its real cost, not a free token, entering disabled', async () => {
    const g = setup(); g.board[1][1].site = site('Ancient Thaw');
    const beast = card('Polar Bears'); g.decks[1].collection = [beast]; const before = availableMana(g, 1);
    expect(await resolveAncientThaw(g, 1, 1, 1, beast.id)).toBe(true);
    expect(availableMana(g, 1)).toBe(before - 2); expect(g.decks[1].collection).toHaveLength(0);
    const summoned = g.board[1][1].units.find(u => u.name === 'Polar Bears')!;
    expect((summoned as Token).power).toBe(2); expect((summoned as any)._srcCard.id).toBe(beast.id);
    expect(isMinionDisabledHere(g, summoned)).toBe(true);
  });
  it('rejects wrong printings, missing threshold or mana without removing the card or spending', async () => {
    for (const mode of ['beta', 'threshold', 'mana']) {
      const g = setup(); g.board[1][1].site = site('Ancient Thaw');
      const beast = card(mode, mode === 'beta' ? { setName: 'Beta', setCode: 'BET' } : mode === 'threshold' ? { threshold: { Fire: 1 } } : { cost: 100 });
      g.decks[1].collection = [beast]; const before = availableMana(g, 1);
      expect(await resolveAncientThaw(g, 1, 1, 1, beast.id), mode).toBe(false);
      expect(g.decks[1].collection).toEqual([beast]); expect(availableMana(g, 1)).toBe(before);
    }
  });
  it('cancels cleanly and revalidates resources and collection identity after the choice window', async () => {
    for (const mode of ['cancel', 'removed', 'unaffordable']) {
      const g = setup(); g.board[1][1].site = site('Ancient Thaw'); const beast = card(mode); g.decks[1].collection = [beast];
      const before = availableMana(g, 1);
      const result = await resolveAncientThaw(g, 1, 1, 1, undefined, async options => {
        expect(options.map(c => c.id)).toContain(beast.id);
        if (mode === 'removed') g.decks[1].collection = [];
        if (mode === 'unaffordable') beast.cost = 100;
        return mode === 'cancel' ? null : beast.id;
      });
      expect(result, mode).toBe(false); expect(availableMana(g, 1)).toBe(before);
      expect(g.board[1][1].units).toHaveLength(0);
    }
  });
  it('includes the Mock Court tax in the cast cost exactly once', async () => {
    const g = setup(); g.board[1][1].site = site('Ancient Thaw'); g.board[0][0].site = site('Mock Court', 2);
    const beast = card('Ordinary Beast', { rarity: 'Ordinary' }); g.decks[1].collection = [beast]; const before = availableMana(g, 1);
    expect(await resolveAncientThaw(g, 1, 1, 1, beast.id)).toBe(true); expect(availableMana(g, 1)).toBe(before - 4);
  });
  it('honors an already-resolved Hummocks area before the Beast’s entry disable is applied', async () => {
    const g = setup(); g.board[1][1].site = site('Ancient Thaw'); g.board[1][0].site = site('Humming Hummocks');
    runPlacedSiteGenesisForTest(g, 1, 0, 1, { id: 'hummocks', kind: 'Site', name: 'Humming Hummocks', elements: ['Earth'] });
    const beast = card('Protected Beast'); g.decks[1].collection = [beast];
    expect(await resolveAncientThaw(g, 1, 1, 1, beast.id)).toBe(true);
    expect(isMinionDisabledHere(g, g.board[1][1].units[0])).toBe(false);
  });
});

it('Ground Slam uses the clicked site of an animated 2x2 ally for both the strike and the splash', async () => {
  const g = setup();
  const drought = aura(g, 'Drought');
  drought.cost = 4;
  const giant = await animateAura(g, drought);
  expect(giant.power).toBe(4);
  g.board[2][2].site!.controller = 2;
  const hit = unit(g, 3, 2), miss = unit(g, 0, 1);
  const before = g.avatars[2].life;
  expect(await runSpell(g, 1, { name: 'Ground Slam', spellCode: 'GROUND_SLAM' }, { kind: 'click', x: 2, y: 2 })).toBe(true);
  expect(g.avatars[2].life).toBe(before - 4);
  expect(hit.damage).toBe(2);
  expect(miss.damage).toBe(0);
  expect(giant.damage ?? 0).toBe(0);
});

describe('Humming Hummocks', () => {
  function activate(g: Game) {
    const source = site('Humming Hummocks'); source.elements = ['Earth']; source.isWater = false; g.board[1][1].site = source;
    runPlacedSiteGenesisForTest(g, 1, 1, 1, { id: 'h-card', kind: 'Site', name: source.name, elements: ['Earth'] }); return source;
  }
  it('protects a dynamic nearby area, including newly arrived allies, but not enemies or other regions', () => {
    const g = setup(); activate(g);
    const ally = unit(g, 1, 2, { player: 1 }), enemy = unit(g, 1, 2), below = unit(g, 1, 2, { player: 1, region: 'underwater' });
    expect(hummingHummocksProtects(g, ally)).toBe(true); expect(hummingHummocksProtects(g, enemy)).toBe(false); expect(hummingHummocksProtects(g, below)).toBe(false);
    const late = unit(g, 2, 2, { player: 1 }); expect(hummingHummocksProtects(g, late)).toBe(true);
    damageUnit(g, late, 3, { sourceMagic: true }); expect(late.damage).toBe(0);
    damageUnit(g, late, 3, { sourceUnit: enemy, isRangedStrike: false }); expect(late.damage).toBe(3);
  });
  it('covers units only, moves with its source and expires only on its controller’s next turn', () => {
    const g = setup(), source = activate(g), ally = unit(g, 2, 2, { player: 1 });
    expect(hummingHummocksProtects(g, ally)).toBe(true);
    expect(hummingHummocksProtects(g, artifact(g, 2, 1))).toBe(false);
    expect(hummingHummocksProtects(g, g.board[1][2].site!, { x: 2, y: 1 })).toBe(false);
    expect(hummingHummocksProtects(g, aura(g, 'Nearby allied aura', 2, 1))).toBe(false);
    expect(hummingHummocksProtects(g, aura(g, 'Nearby enemy aura', 2, 1, 2))).toBe(false);
    g.board[1][1].site = site('replacement'); g.board[3][4].site = source;
    expect(hummingHummocksProtects(g, ally)).toBe(false);
    g.turn = 2; g.turnNumber = 2; beginTurnForTest(g); expect((g as any)._hummingHummocksEffects).toHaveLength(1);
    g.turn = 1; g.turnNumber = 3; beginTurnForTest(g); expect((g as any)._hummingHummocksEffects).toHaveLength(0);
  });
  it('prevents Magic movement/banishment but not unit-generated pulls or game-rule banishment', () => {
    const g = setup(); activate(g); const ally = unit(g, 2, 1, { player: 1 }), puller = unit(g, 3, 1);
    (g as any)._currentSpellCasting = { name: 'Test Magic', pid: 2 };
    expect(moveUnitTo(g, ally, 3, 1, 'surface', { sourcePlayer: 2, sourceMagic: true })).toBe(false);
    expect(banishUnitInstance(g, ally, { source: 'Test Magic', sourceMagic: true })).toBeNull();
    expect(moveUnitTo(g, ally, 2, 2, 'surface', { sourcePlayer: 2, sourceUnit: puller })).toBe(true);
    expect(banishUnitInstance(g, ally, { source: 'game-state check', gameRule: true })).not.toBeNull();
  });
  it('ignores non-unit Silence and wall restrictions without removing its Ward or losing the area grant', () => {
    const g = setup(); const source = activate(g); const ally = unit(g, 1, 1, { player: 1, power: 1, atk: 1, def: 10 });
    (ally as any)._ward = 1;
    aura(g, 'Silence').effect = { silence: true };
    const wall = aura(g, 'Wall of Air', 1, 1, 2); wall.shape = 'border'; wall.borderDir = 'E';
    expect(unitIsSilenced(g, ally)).toBe(false); expect(hummingHummocksProtects(g, ally)).toBe(true);
    expect(neighborsFor(ally, g).some(p => p.x === 2 && p.y === 1 && p.region === 'surface')).toBe(true);
    expect((ally as any)._ward).toBe(1);
    (source as any)._sinterfeeSilenced = true; expect(hummingHummocksProtects(g, ally)).toBe(true);
    const sister = unit(g, 2, 1, { player: 2 }, card('Sisters of Silence', { subTypes: ['Mortal'] }));
    expect(unitIsSilenced(g, ally)).toBe(true); expect(sister).toBeDefined();
  });
  it('covers an artifact while it is an Automaton, but not another item carried by an ally', () => {
    const g = setup(); activate(g);
    const ally = unit(g, 1, 1, { player: 1 });
    const equipment = artifact(g, 1, 1, 'Poisonous Dagger');
    equipment.carriedBy = ally.id; ally.carrying = [equipment.id];
    const relic = artifact(g, 2, 1, 'Wiccan Tools');
    g.board[1][3].site!.name = 'Infusion Factory';
    syncInfusionFactoryAutomata(g);
    expect(hummingHummocksProtects(g, equipment)).toBe(false);
    expect(hummingHummocksProtects(g, relic)).toBe(true);
    g.board[1][3].site!.name = 'Steppe';
    syncInfusionFactoryAutomata(g);
    expect(hummingHummocksProtects(g, relic)).toBe(false);
  });
  it('allows Acid Rain and Atlantean Fate to affect ordinary sites and artifacts', () => {
    const g = setup(); activate(g); const target = g.board[1][2].site!; target.elements = ['Fire']; target.isWater = false;
    target.rarity = 'Exceptional';
    const relic = artifact(g, 2, 1); aura(g, 'Acid Rain').effect = { silenceSitesArtifacts: true };
    expect(artifactIsSilenced(g, relic)).toBe(true); expect(siteAbilitiesSuppressedAt(g, 2, 1, target)).toBe(true);
    g.auras = [];
    aura(g, 'Atlantean Fate'); applyAtlanteanFateEffect(g); expect(target.elements).toEqual(['Water']); expect(target.isWater).toBe(true);
    (target as any)._sinterfeeSilenced = true; expect(siteAbilitiesSuppressedAt(g, 2, 1, target)).toBe(true);
  });
});

describe('Man-made Ice Age and Permafrost', () => {
  async function animateIceAge(g: Game) {
    const ice = aura(g, 'Man-made Ice Age', 1, 1, 2);
    const animated = await animateAura(g, ice);
    expect(g.auras).toHaveLength(0);
    return { ice, animated };
  }

  it('Ice Age continuously disables only minions and artifacts atop its 2x2 sites', () => {
    const g = setup(), ice = aura(g, 'Man-made Ice Age'); const frozen = unit(g, 1, 1), below = unit(g, 1, 1, { region: 'underwater' }), outside = unit(g, 3, 1);
    expect(isMinionDisabledHere(g, frozen)).toBe(true); expect(isMinionDisabledHere(g, below)).toBe(false); expect(isMinionDisabledHere(g, outside)).toBe(false);
    expect(iceAgeDisablesAt(g, 2, 2, 'surface')).toBe(true); expect(isMinionDisabledHere(g, g.avatars[1])).toBe(false);
    const frozenArtifact = artifact(g, 2, 2); const submergedArtifact = artifact(g, 2, 2, 'Submerged relic'); submergedArtifact.region = 'underwater';
    expect(artifactIsSilenced(g, frozenArtifact)).toBe(true); expect(artifactIsSilenced(g, submergedArtifact)).toBe(false);
    g.auras = g.auras.filter(a => a !== ice); expect(isMinionDisabledHere(g, frozen)).toBe(false);
  });
  it('keeps freezing while animated and self-disabled, following its current footprint until restoration', async () => {
    const g = setup();
    const oldFootprint = unit(g, 1, 2), newFootprint = unit(g, 3, 2);
    const underwater = unit(g, 3, 2, { region: 'underwater' });
    const relic = artifact(g, 2, 2), outsideRelic = artifact(g, 3, 1, 'New footprint relic');
    const { ice, animated } = await animateIceAge(g);

    expect(animated.player).toBe(ice.player);
    expect(isMinionDisabledHere(g, animated)).toBe(true);
    expect(isMinionDisabledHere(g, oldFootprint)).toBe(true);
    expect(artifactIsSilenced(g, relic)).toBe(true);
    expect(isMinionDisabledHere(g, newFootprint)).toBe(false);

    // A disabled minion cannot step itself, but can still be moved forcibly.
    expect(moveUnitTo(g, animated, 2, 1, 'surface', { teleport: true })).toBe(true);
    expect(isMinionDisabledHere(g, animated)).toBe(true);
    expect(isMinionDisabledHere(g, oldFootprint)).toBe(false);
    expect(isMinionDisabledHere(g, newFootprint)).toBe(true);
    expect(isMinionDisabledHere(g, underwater)).toBe(false);
    expect(artifactIsSilenced(g, outsideRelic)).toBe(true);

    g.turnNumber += 2;
    restoreEnchantressAnimatedAuras(g, 1);
    expect(g.auras).toMatchObject([{ id: ice.id, anchor: { x: 2, y: 1 } }]);
    expect(isMinionDisabledHere(g, newFootprint)).toBe(true);
    expect(isMinionDisabledHere(g, oldFootprint)).toBe(false);
  });
  it('distinguishes an independent silence from its own disabling aura', async () => {
    const g = setup(), frozen = unit(g, 1, 2);
    const { animated } = await animateIceAge(g);
    expect(isMinionDisabledHere(g, frozen)).toBe(true);

    Object.assign(g, { _tempSilencedUnits: { [animated.id]: g.turnNumber } });
    expect(unitIsSilenced(g, animated)).toBe(true);
    expect(isMinionDisabledHere(g, animated)).toBe(false);
    expect(isMinionDisabledHere(g, frozen)).toBe(false);

    g.turnNumber++;
    expect(isMinionDisabledHere(g, animated)).toBe(true);
    expect(isMinionDisabledHere(g, frozen)).toBe(true);
  });
  it('Silence continues to silence itself and other affected minions when animated, until independently disabled', async () => {
    const g = setup(), nearby = unit(g, 2, 2), outside = unit(g, 3, 2);
    const silence = aura(g, 'Silence'); silence.effect = { silence: true };
    const animated = await animateAura(g, silence);
    expect(unitIsSilenced(g, animated)).toBe(true);
    expect(unitIsSilenced(g, nearby)).toBe(true);
    expect(unitIsSilenced(g, outside)).toBe(false);

    expect(disableUnitUntilNextTurn(g, animated, 1, 'Frost Breath')).toBe(true);
    expect(isMinionDisabledHere(g, animated)).toBe(true);
    expect(unitIsSilenced(g, nearby)).toBe(false);
  });
  it.each(['Silence', 'Man-made Ice Age'])('uses the original aura order when %s and the other animated aura would remove each other', async older => {
    const g = setup(), nearby = unit(g, 2, 2);
    const newer = older === 'Silence' ? 'Man-made Ice Age' : 'Silence';
    const first = aura(g, older), second = aura(g, newer);
    (older === 'Silence' ? first : second).effect = { silence: true };

    // Reverse the animation order to make sure gaining the minion type
    // doesn't change the timestamp of the ability that was already in play.
    await animateAura(g, second);
    await animateAura(g, first);
    expect(unitIsSilenced(g, nearby)).toBe(older === 'Silence');
    expect(isMinionDisabledHere(g, nearby)).toBe(older === 'Man-made Ice Age');
  });
  it('replaces timed disable expiry until the minion leaves Permafrost', () => {
    const g = setup(); g.board[1][1].site = site('Permafrost'); const frozen = unit(g, 1, 1);
    disableUnitUntilNextTurn(g, frozen, 1, 'Test'); capturePermafrostDisables(g);
    g.turn = 1; g.turnNumber = 3; beginTurnForTest(g); expect(isMinionDisabledHere(g, frozen)).toBe(true);
    expect(moveUnitTo(g, frozen, 2, 1, 'surface', { teleport: true })).toBe(true); expect(isMinionDisabledHere(g, frozen)).toBe(false);
  });
  it('does not wake a Slumbering Giantess when damaged on Permafrost, but wakes it after leaving', () => {
    const g = setup(); g.board[1][1].site = site('Permafrost'); const giant = unit(g, 1, 1, {}, card('Slumbering Giantess'));
    (giant as any)._slumberingDisabled = true; damageUnit(g, giant, 1, { sourceUnit: g.avatars[1] });
    expect(isMinionDisabledHere(g, giant)).toBe(true);
    moveUnitTo(g, giant, 2, 1, 'surface', { teleport: true }); expect(isMinionDisabledHere(g, giant)).toBe(false);
  });
  it('retains an aura disable after Ice Age leaves, and does not retain disable for immune units', () => {
    const g = setup(); g.board[1][1].site = site('Permafrost'); const frozen = unit(g, 1, 1); aura(g, 'Man-made Ice Age');
    expect(isMinionDisabledHere(g, frozen)).toBe(true); g.auras = []; expect(isMinionDisabledHere(g, frozen)).toBe(true);
    const immune = unit(g, 1, 1, {}, card('Unfreezable', { text: "Can't be disabled." }));
    expect(disableUnitUntilNextTurn(g, immune, 1, 'Test')).toBe(false); expect(isMinionDisabledHere(g, immune)).toBe(false);
  });
  it('retains Legion-sourced disable after its source leaves and clears it on departure from Permafrost', () => {
    const g = setup(); g.board[1][1].site = site('Permafrost'); const frozen = unit(g, 1, 1), legion = unit(g, 4, 3, { player: 1 }, card('Hibernal Legion'));
    (frozen as any)._hibernalFrozenBy = [{ sourceId: legion.id }]; expect(isMinionDisabledHere(g, frozen)).toBe(true);
    g.board[3][4].units = g.board[3][4].units.filter(u => u.id !== legion.id); expect(isMinionDisabledHere(g, frozen)).toBe(true);
    moveUnitTo(g, frozen, 2, 1, 'surface', { teleport: true }); expect(isMinionDisabledHere(g, frozen)).toBe(false);
  });
  it('does not bind disable when Permafrost enters already silenced', () => {
    const g = setup(); g.board[1][1].site = site('Permafrost'); aura(g, 'Acid Rain').effect = { silenceSitesArtifacts: true }; const frozen = unit(g, 1, 1);
    disableUnitUntilNextTurn(g, frozen, 1, 'Test'); expect((frozen as any)._permafrostBinding).toBeUndefined();
    g.turn = 1; g.turnNumber = 3; beginTurnForTest(g); expect(isMinionDisabledHere(g, frozen)).toBe(false);
  });
});

describe('None Survive the Sun', () => {
  it('burns local surface minions for 20, other surface minions for 1, never Avatars/subsurface/void, then moves west', () => {
    const g = setup(), sun = aura(g, 'None Survive the Sun', 2, 1); const near = unit(g, 2, 1), far = unit(g, 0, 1), underwater = unit(g, 2, 1, { region: 'underwater' });
    g.board[0][4].site = null; const voidUnit = unit(g, 4, 0, { region: 'void', voidwalk: true }); const life = g.avatars[1].life;
    processReleasedAuraEnd(g); expect(g.board[1][2].units).not.toContain(near); expect(far.damage).toBe(1); expect(underwater.damage).toBe(0); expect(voidUnit.damage).toBe(0);
    expect(g.avatars[1].life).toBe(life); expect(sun.anchor.x).toBe(1);
  });
  it('is dispelled at the western edge and releases its real source card exactly once', () => {
    const g = setup(), sun = aura(g, 'None Survive the Sun', 0, 1);
    const source: Card = { id: 'sun-card', kind: 'AuraCard', name: sun.name, element: 'Fire', cost: 6, threshold: { Fire: 3 } };
    trackAuraSourceCard(g, sun, 1, source); processReleasedAuraEnd(g); processReleasedAuraEnd(g);
    expect(g.auras).not.toContain(sun); expect(g.cemetery[1].filter(c => c.id === source.id)).toHaveLength(1);
  });
  it('wraps exactly one step through Magellan Globe and affects both seam columns', () => {
    const g = setup(), sun = aura(g, 'None Survive the Sun', 0, 1); artifact(g, 4, 3, 'Magellan Globe');
    processReleasedAuraEnd(g); expect(sun.anchor.x).toBe(4); expect(g.auras).toContain(sun);
    const left = unit(g, 0, 1), right = unit(g, 4, 1); processReleasedAuraEnd(g);
    expect(g.board[1][0].units).not.toContain(left); expect(g.board[1][4].units).not.toContain(right); expect(sun.anchor.x).toBe(3);
  });
});

describe('Rite of Eruption', () => {
  it('waits for its controller’s turn, damages the 1/3/5 site grid in both regions then destroys the center', () => {
    const g = setup(), rite = aura(g, 'Rite of Eruption', 2, 1); const diagonal = unit(g, 1, 0), adjacent = unit(g, 1, 1), below = unit(g, 2, 0, { region: 'underwater' }), center = unit(g, 2, 1);
    const art = artifact(g, 2, 1); const centerSource: Card = { id: 'center-real', kind: 'Site', name: 'Center site', elements: ['Water'] };
    (g.board[1][2].site as any)._srcCard = centerSource;
    processReleasedAuraStart(g, 2); expect(diagonal.damage).toBe(0); expect(g.auras).toContain(rite);
    processReleasedAuraStart(g, 1); expect(diagonal.damage).toBe(1); expect(adjacent.damage).toBe(3); expect(below.damage).toBe(3);
    expect(g.board[1][2].units).not.toContain(center); expect(g.artifacts).not.toContain(art); expect(g.board[1][2].site?.rubble).toBe(true); expect(g.cemetery[1]).toContain(centerSource); expect(g.auras).not.toContain(rite);
  });
  it('does not damage units in void squares and respects immutable center sites', () => {
    const g = setup(); aura(g, 'Rite of Eruption', 2, 1); g.board[0][1].site = null;
    const voidUnit = unit(g, 1, 0, { region: 'void', voidwalk: true }); const bedrock = site('Bedrock'); bedrock.text = "Can't be modified. Can't be destroyed."; g.board[1][2].site = bedrock;
    processReleasedAuraStart(g, 1); expect(voidUnit.damage).toBe(0); expect(g.board[1][2].site).toBe(bedrock); expect(bedrock.rubble).not.toBe(true);
  });
  it('breaks a center site Ward instead of destroying that site', () => {
    const g = setup(); aura(g, 'Rite of Eruption', 2, 1); const center = g.board[1][2].site!; (center as any)._ward = 1;
    processReleasedAuraStart(g, 1); expect(g.board[1][2].site).toBe(center); expect(center.rubble).not.toBe(true); expect((center as any)._ward).toBeUndefined();
  });
});
