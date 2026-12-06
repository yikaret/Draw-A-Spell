import { describe, expect, it, vi } from 'vitest';
import {
  activateAdeptIllusionist, activateAncientDragonfire, activateBarrowWight, activateBatteringRam, ancientDragonTargets,
  availableMana, beginCastFromHand, damageUnit, destroyArtifact, grantWard,
  handleUnitSummoned, isMinionDisabledHere, isUnitSummonable, killUnitDirect, moveUnitTo,
  neighborsFor, processAinoAtEndOfTurn, processBelfryAtEndOfTurn, processOmphalosAtEndOfTurn,
  playUnitFromHand, runPlacedSiteGenesisForTest, startGameForTest, strikeDamagePlus, unitAbilityValueNow, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Token, type Unit,
} from './App';
import { runSpell } from './abilities/spells';

type UnitCard = Extract<Card, { kind: 'Unit' }>;

function setup() {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', life: 20, power: 1, element: 'Earth',
  });
  const g = startGameForTest({ avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3; g.viewRegion = 'surface';
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { type: 'Site', id: `site-${x}-${y}`, name: 'Plain', isWater: false, controller: 1, elements: ['Air'] };
  }
  return g;
}

function minion(g: Game, name: string, x = 1, y = 1, opts: Partial<Token> = {}) {
  const card: UnitCard = { id: `card-${name}`, kind: 'Unit', name, element: 'Earth', cost: 2, power: 5,
    threshold: {}, subTypes: opts.subTypes, spellcaster: false };
  const token: Token & { _srcCard: UnitCard } = { id: name, kind: 'Token', name, player: 1, element: card.element, x, y,
    region: 'surface', tapped: false, carrying: [], damage: 0, power: 5, _srcCard: card, ...opts };
  g.board[y][x].units.push(token);
  return token;
}

function artifact(g: Game, name: string, x: number, y: number, bearer?: Unit, owner: PlayerId = 1) {
  const art: Artifact = { id: name, kind: 'Artifact', name, owner, player: bearer?.player ?? (name === 'Belfry' ? owner : null),
    x, y, region: bearer?.region ?? 'surface', carriedBy: bearer?.id ?? null };
  g.artifacts.push(art);
  if (bearer) bearer.carrying.push(art.id);
  else g.board[y][x].artifacts.push(art);
  return art;
}

function silence(g: Game, x = 1, y = 1) {
  g.auras.push({ id: 'acid', kind: 'Aura', name: 'Acid Rain', player: 2, element: 'Water',
    cost: 3, threshold: {}, shape: 'single', anchor: { x, y }, effect: { silence: true, silenceSitesArtifacts: true } });
}

describe('Phase 1 gap closures', () => {
  it('counts every covered Mortal for each Faerie and dispels Midsummer when the last Faerie leaves', () => {
    const g = setup();
    const faerie = minion(g, 'Faerie', 1, 1, { subTypes: ['Faerie'] });
    const mortal = minion(g, 'Mortal', 2, 1, { subTypes: ['Mortal'] });
    const other = minion(g, 'Other Mortal', 2, 2, { subTypes: ['Mortal'] });
    const outside = minion(g, 'Outside Mortal', 3, 1, { subTypes: ['Mortal'] });
    g.auras.push({ id: 'midsummer', kind: 'Aura', name: "A Midsummer Night's Dream", player: 1, element: 'Air',
      cost: 4, threshold: {}, shape: '2x2', anchor: { x: 1, y: 1 } });
    expect(strikeDamagePlus(g, faerie)).toBe(7);
    expect(isMinionDisabledHere(g, mortal)).toBe(true);
    expect(isMinionDisabledHere(g, other)).toBe(true);
    expect(isMinionDisabledHere(g, outside)).toBe(false);
    expect(moveUnitTo(g, faerie, 0, 1, 'surface')).toBe(true);
    expect(g.auras).toHaveLength(0);
    expect(isMinionDisabledHere(g, mortal)).toBe(false);
  });

  it('lets Adept Illusionist search the book, choose a hand copy, and summon it at its own occupied location', async () => {
    const g = setup();
    const adept = minion(g, 'Adept Illusionist');
    g.decks[1].spellbook = [{ ...adept._srcCard, id: 'book-copy' }];
    g.handSpells[1].push({ ...adept._srcCard, id: 'hand-copy' });
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') { request.resolve(true); return; }
      if (request.kind !== 'single') throw new Error('Expected a physical copy or destination choice');
      request.resolve(request.options.find(option => option.value === 'hand:hand-copy')?.value ??
        request.options.find(option => option.label === 'Tile 7')?.value);
    }, async () => expect(await activateAdeptIllusionist(g, 1, adept.id)).toBe(true));
    expect(adept.tapped).toBe(true);
    expect(g.board[1][1].units).toContainEqual(expect.objectContaining({
      name: 'Adept Illusionist', _srcCard: expect.objectContaining({ id: 'hand-copy' }),
    }));
    expect(g.decks[1].spellbook).toContainEqual(expect.objectContaining({ id: 'book-copy' }));
    expect(g.log.some(line => line.includes('shuffles the Spellbook'))).toBe(true);
  });
  it('gives Alabaster Box healing to the bearer’s controller, not its owner or a loose Box', () => {
    const g = setup();
    g.avatars[1].life = 15; g.avatars[2].life = 15;
    const bearer = minion(g, 'Borrower', 1, 1, { player: 2 });
    const box = artifact(g, 'Alabaster Box', 1, 1, bearer, 1);
    killUnitDirect(g, minion(g, 'First dead', 1, 2));
    expect([g.avatars[1].life, g.avatars[2].life]).toEqual([15, 16]);
    box.carriedBy = null;
    killUnitDirect(g, minion(g, 'Second dead', 1, 2));
    expect([g.avatars[1].life, g.avatars[2].life]).toEqual([15, 16]);
  });

  it('suppresses both Belfry and Omphalos while silenced, and restores their printed effects when Silence ends', () => {
    const g = setup();
    const ally = minion(g, 'Ally', 1, 1, { tapped: true });
    artifact(g, 'Belfry', 1, 1);
    const privateHand = artifact(g, 'Algor Omphalos', 1, 1);
    g.decks[1].spellbook.push({ id: 'secret', kind: 'Spell', name: 'Secret', cost: 1, threshold: {}, element: 'Air' });
    silence(g);
    processBelfryAtEndOfTurn(g, 1); processOmphalosAtEndOfTurn(g, 1);
    expect(ally.tapped).toBe(true);
    expect(g.decks[1].spellbook).toHaveLength(1);
    g.auras.length = 0;
    processBelfryAtEndOfTurn(g, 1); processOmphalosAtEndOfTurn(g, 1);
    expect(ally.tapped).toBe(false);
    expect(privateHand).toMatchObject({ _algorHand: [{ id: 'secret' }] });
  });

  it('destroys Mortals directly, passing damage prevention but breaking Ward instead of killing a Warded Mortal', async () => {
    const g = setup();
    const turtle = minion(g, 'Tufted Turtles', 1, 1, { subTypes: ['Mortal'] });
    const warded = minion(g, 'Warded Mortal', 2, 1, { subTypes: ['Mortal'] });
    const beast = minion(g, 'Spared Beast', 3, 1, { subTypes: ['Beast'] });
    grantWard(warded, 1, g);
    await runSpell(g, 1, { name: 'All Mortals Gone', spellCode: 'ALL_MORTALS_GONE' }, { kind: 'immediate' });
    expect(g.board[1][1].units).not.toContain(turtle);
    expect(g.board[1][2].units).toContain(warded);
    expect(warded).not.toHaveProperty('_ward');
    expect(g.board[1][3].units).toContain(beast);
  });

  it('blocks Arc Lightning declaration against either magic protection; Silence disables only the protecting artifact', async () => {
    const g = setup();
    const av = g.avatars[1];
    Object.assign(av, { x: 1, y: 2, region: 'surface' });
    const protectedBearer = minion(g, 'Bearer', 1, 1, { player: 2 });
    const undead = minion(g, 'Undead', 2, 1, { player: 2, subTypes: ['Undead'] });
    artifact(g, 'Amulet of Niniane', 1, 1, protectedBearer, 2);
    artifact(g, 'Arcade of Bones', 3, 1);
    const zap = (x: number, y: number) =>
      runSpell(g, 1, { name: 'Arc Lightning', spellCode: 'ARC_LIGHTNING' }, { kind: 'click', x, y, targetRegion: 'surface' });
    expect(await zap(1, 1)).toBe(false);
    expect(await zap(2, 1)).toBe(false);
    damageUnit(g, protectedBearer, 2, { sourceMagic: true });
    expect(protectedBearer.damage).toBe(0);
    silence(g);
    expect(await zap(1, 1)).toBe(true);
    expect(protectedBearer.damage).toBe(4);
    expect(undead.damage).toBe(0);
  });

  it('derives Angel Ascendant’s ward bonuses continuously without removing an existing Ward for Silence', () => {
    const g = setup();
    const angel = minion(g, 'Angel Ascendant');
    expect(strikeDamagePlus(g, angel)).toBe(5);
    grantWard(angel, 1, g);
    expect(strikeDamagePlus(g, angel)).toBe(6);
    expect(unitAbilityValueNow(g, angel, 'airborne')).toBe(1);
    silence(g);
    expect(angel).toHaveProperty('_ward', 1);
    expect(strikeDamagePlus(g, angel)).toBe(5);
    expect(unitAbilityValueNow(g, angel, 'airborne')).toBe(0);
    g.auras.length = 0;
    expect(strikeDamagePlus(g, angel)).toBe(6);
    expect(unitAbilityValueNow(g, angel, 'airborne')).toBe(1);
  });

  it('uses life loss for Samael and counts an oversized Evil minion only once', async () => {
    const g = setup();
    const oversized = minion(g, 'Oversized Evil', 2, 1, { player: 2, subTypes: ['Demon'], size2x2: true });
    g.board[1][3].units.push(oversized);
    grantWard(g.avatars[2], 1, g);
    const samael = minion(g, 'Archangel Samael');
    await handleUnitSummoned(g, 1, samael, samael._srcCard);
    expect(g.avatars[2].life).toBe(19);
    expect(g.avatars[2]).toHaveProperty('_ward', 1);
  });

  it('leaves Army of the Dead’s Skeleton only on real damage or an unsilenced move', () => {
    const g = setup();
    const army = minion(g, 'Army of the Dead', 1, 1, { power: 10 });
    const barricade = artifact(g, 'Makeshift Barricade', 1, 1);
    damageUnit(g, army, 1, { sourceUnit: minion(g, 'Enemy', 1, 1, { player: 2 }), isDamage: true });
    const skeletons = () => g.board.flatMap(row => row.flatMap(cell => cell.units)).filter(unit => /^Skeleton\b/i.test(unit.name));
    expect(skeletons()).toHaveLength(0);
    expect(army.damage).toBe(0);
    destroyArtifact(g, barricade);
    silence(g);
    damageUnit(g, army, 1, { isDamage: true });
    expect(army.damage).toBe(1);
    expect(skeletons()).toHaveLength(0);
    g.auras[0].shape = '2x2';
    expect(moveUnitTo(g, army, 2, 1, 'surface')).toBe(true);
    expect(skeletons()).toHaveLength(0);
    g.auras.length = 0;
    expect(moveUnitTo(g, army, 3, 1, 'surface')).toBe(true);
    damageUnit(g, army, 1, { isDamage: true });
    expect(skeletons().map(unit => unit.x)).toEqual([2, 3]);
  });

  it('replaces fire-unit strikes with a Phoenix power bonus unless the ability is silenced', () => {
    const g = setup();
    const phoenix = minion(g, 'Askelon Phoenix');
    const fire = minion(g, 'Fire Minion', 1, 1, { player: 2, element: 'Fire' });
    damageUnit(g, phoenix, 3, { isRangedStrike: false, sourceUnit: fire });
    expect(phoenix.damage).toBe(0);
    expect(strikeDamagePlus(g, phoenix)).toBe(6);
    silence(g);
    damageUnit(g, phoenix, 2, { isRangedStrike: false, sourceUnit: fire });
    expect(phoenix.damage).toBe(2);
    expect(strikeDamagePlus(g, phoenix)).toBe(6);
  });

  it('does not offer Aino’s optional step when Immobile or blocked by Gnome Hollows', async () => {
    const g = setup();
    const aino = minion(g, 'Aino', 1, 0, { power: 3, immobile: true });
    const prompt = vi.fn();
    await withModalQueueForTest(prompt, () => processAinoAtEndOfTurn(g, 1));
    expect(prompt).not.toHaveBeenCalled();
    aino.immobile = false;
    g.board[g.height - 1][1].site!.name = 'Gnome Hollows';
    await withModalQueueForTest(prompt, () => processAinoAtEndOfTurn(g, 1));
    expect(prompt).not.toHaveBeenCalled();
    g.board[g.height - 1][1].site!.name = 'Plain';
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') request.resolve(true);
    }, async () => {
      processAinoAtEndOfTurn(g, 1);
      await vi.waitFor(() => expect(aino.y).toBe(g.height - 1));
    });
  });

  it('removes the Astral Alcazar route when the source site is silenced', () => {
    const g = setup();
    g.board[1][1].site!.name = 'Astral Alcazar';
    g.board[g.height - 1][g.width - 1].site = null;
    const traveler = minion(g, 'Voidwalker', 1, 1, { voidwalk: true });
    const reaches = () => neighborsFor(traveler, g, { maxSteps: 1 }).some(
      step => step.x === g.width - 1 && step.y === g.height - 1 && step.region === 'void',
    );
    expect(reaches()).toBe(true);
    silence(g);
    expect(reaches()).toBe(false);
  });

  it('excludes a disabled Earth site from Avatar of Earth’s power count', () => {
    const g = setup();
    const avatar = g.avatars[1];
    avatar.name = 'Avatar of Earth';
    const site = g.board[avatar.y][avatar.x].site!;
    site.elements = ['Earth'];
    const initial = strikeDamagePlus(g, avatar);
    const blightstone = artifact(g, 'Blightstone', avatar.x, avatar.y);
    expect(strikeDamagePlus(g, avatar)).toBe(initial - 1);
    destroyArtifact(g, blightstone);
    expect(strikeDamagePlus(g, avatar)).toBe(initial);
  });

  it('requires a real Dragonfire location and strikes an oversized unit that overlaps it', () => {
    const g = setup();
    const dragon = minion(g, 'Ancient Dragon', 1, 1, { element: 'Fire', airborne: true });
    const titan = minion(g, 'Oversized Victim', 2, 1, { player: 2, power: 10, size2x2: true });
    Object.assign(titan, { _multiTiles: [{ x: 2, y: 1, region: 'surface' }, { x: 2, y: 2, region: 'surface' }] });
    g.board[2][2].units.push(titan);
    g.board[0][0].site = null;
    expect(ancientDragonTargets(g, dragon)).not.toContainEqual(expect.objectContaining({ x: 0, y: 0 }));
    expect(activateAncientDragonfire(g, dragon, 0, 0)).toBe(false);
    expect(dragon.tapped).toBe(false);
    expect(activateAncientDragonfire(g, dragon, 2, 2)).toBe(true);
    expect(titan.damage).toBe(4);
  });

  it('offers Raphael both choices for either nearby Avatar and strikes with its current power', async () => {
    const g = setup();
    Object.assign(g.avatars[1], { x: 1, y: 2 });
    Object.assign(g.avatars[2], { x: 2, y: 1 });
    const angel = minion(g, 'Archangel Raphael', 1, 1, { power: 6 });
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the Genesis choice');
      expect(request.options.map(option => option.value)).toEqual(['ward:1', 'strike:1', 'ward:2', 'strike:2']);
      request.resolve('strike:1');
    }, async () => { await handleUnitSummoned(g, 1, angel, angel._srcCard); });
    expect(g.avatars[1].life).toBe(14);
    expect(g.avatars[2].life).toBe(20);
  });

  it.each([false, true])('Accusation reveals Atlas cards and lets the correct player select them (Evil=%s)', async evil => {
    const g = setup();
    g.handSpells[2].push({ id: 'secret', kind: 'Spell', name: 'Secret spell', cost: 1, threshold: {}, element: 'Air' });
    g.handAtlas[2].push({ id: 'site', kind: 'Site', name: 'Revealed site', elements: ['Air'] });
    if (evil) minion(g, 'Recruit', 1, 1, { player: 2, subTypes: ['Demon'] });
    const prompts: string[] = [];
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the revelatory choice');
      prompts.push(request.title);
      const options = request.options.map(option => option.value);
      if (options.includes('site')) request.resolve('site');
      else { expect(options).toEqual(['']); request.resolve(''); }
    }, async () => { await runSpell(g, 1, { name: 'Accusation', spellCode: 'ACCUSATION' }, { kind: 'immediate' }); });
    expect(prompts).toEqual(evil ? ['Accusation — Revealed Hand'] :
      ['Accusation — Revealed Hand', 'Accusation — Choose a Card']);
    expect(g.banished[2]).toContainEqual(expect.objectContaining({ id: 'site' }));
    expect(g.handSpells[2]).toHaveLength(1);
  });

  it('has Attack by Night drop ordinary loot but leave an active Magnetic Muzzle attached', async () => {
    const g = setup();
    const enemy = minion(g, 'Enemy bearer', 1, 1, { player: 2 });
    const muzzle = artifact(g, 'Magnetic Muzzle', 1, 1, enemy, 2);
    const loot = artifact(g, 'Ordinary loot', 1, 1, enemy, 2);
    await runSpell(g, 1, { name: 'Attack by Night', spellCode: 'ATTACK_BY_NIGHT' }, { kind: 'immediate' });
    expect(enemy.carrying).toEqual([muzzle.id]);
    expect(g.board[1][1].artifacts).toContain(loot);
    expect(loot).toMatchObject({ carriedBy: null, player: null });
  });

  it('declares and pays Arcane Barrage’s X before sequential projectiles, which still stop at a void gap', async () => {
    const g = setup();
    const caster = g.avatars[1];
    g.board[caster.y][caster.x].units = g.board[caster.y][caster.x].units.filter(unit => unit.id !== caster.id);
    Object.assign(caster, { x: 0, y: 1 });
    g.board[1][0].units.push(caster);
    const first = minion(g, 'First target', 1, 1, { player: 2, power: 1 });
    const second = minion(g, 'Second target', 2, 1, { player: 2, power: 1 });
    const beyond = minion(g, 'Beyond the void', 4, 1, { player: 2 });
    g.board[1][3].site = null;
    const volley: Extract<Card, { kind: 'Spell' }> = {
      id: 'volley', kind: 'Spell', name: 'Arcane Barrage', element: 'Air', cost: 0, threshold: { Air: 3 },
    };
    g.handSpells[1].push(volley);
    const before = availableMana(g, 1);
    const prompts: unknown[] = [];
    await withModalQueueForTest(request => {
      expect(availableMana(g, 1)).toBe(before);
      if (request.kind === 'confirm') { prompts.push('cast'); request.resolve(true); }
      else if (request.kind === 'single') {
        const options = request.options.map(option => option.value);
        const choice = options.includes(3) ? 3 : 'E';
        expect(options).toContain(choice);
        prompts.push(choice);
        request.resolve(choice);
      } else throw new Error(`Unexpected prompt: ${request.title}`);
    }, async () => { await beginCastFromHand(g, 1, volley.id); });
    expect(prompts).toEqual([3, 'E', 'cast']);
    expect(availableMana(g, 1)).toBe(before - 3);
    expect(g.board[1][1].units).not.toContain(first);
    expect(g.board[1][2].units).not.toContain(second);
    expect(beyond.damage).toBe(0);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ id: 'volley', cost: 0 }));
  });

  it('can afford Aramos Mercenaries with only a random discard and full Fire threshold', async () => {
    const g = setup();
    for (const row of g.board) for (const cell of row) cell.site!.controller = 2;
    for (const x of [1, 2]) Object.assign(g.board[1][x].site!, { controller: 1, elements: ['Fire'] });
    const aramos: UnitCard = { id: 'aramos', kind: 'Unit', name: 'Aramos Mercenaries', cost: 3,
      element: 'Fire', threshold: { Fire: 2 }, power: 3, spellcaster: false };
    g.handSpells[1].push(aramos);
    g.handAtlas[1].push({ id: 'payment', kind: 'Site', name: 'Discarded Site', elements: ['Air'] });
    expect(availableMana(g, 1)).toBe(2);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm' && request.title === 'Aramos Mercenaries') request.resolve(true);
      else if (request.kind === 'single') request.resolve(request.options[0].value);
      else throw new Error(`Unexpected prompt: ${request.title}`);
    }, async () => {
      expect(isUnitSummonable(g, 1, aramos)).toBe(true);
      Object.assign(g, { _pendingUnitMode: { pid: 1, cardId: aramos.id, region: 'surface', source: 'hand' } });
      await playUnitFromHand(g, 1, 1, 1, 'surface');
    });
    expect(availableMana(g, 1)).toBe(2);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ id: 'payment' }));
    expect(g.board[1][1].units).toContainEqual(expect.objectContaining({ name: aramos.name }));
  });

  it('pays the declared X before Assorted Animals searches and never recruits two copies of one name', async () => {
    const g = setup();
    for (const x of [1, 2]) g.board[1][x].site!.elements = ['Earth'];
    const spell: Extract<Card, { kind: 'Spell' }> = {
      id: 'animals', kind: 'Spell', name: 'Assorted Animals', element: 'Earth', cost: 0, threshold: { Earth: 2 },
    };
    const animal = (id: string, name: string, cost: number): UnitCard => ({
      id, name, cost, kind: 'Unit', element: 'Earth', power: 1, threshold: {}, subTypes: ['Beast'], spellcaster: false,
    });
    g.handSpells[1].push(spell);
    g.decks[1].spellbook = [animal('fox-one', 'Fox', 1), animal('fox-two', 'Fox', 1), animal('dog', 'Dog', 2)];
    const before = availableMana(g, 1);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') { request.resolve(true); return; }
      if (request.kind !== 'single') throw new Error('Expected the declared cost or search choice');
      const values = request.options.map(option => option.value);
      if (values.includes(3)) { expect(availableMana(g, 1)).toBe(before); request.resolve(3); }
      else if (values.includes('fox-one')) { expect(availableMana(g, 1)).toBe(before - 3); request.resolve('fox-one'); }
      else { expect(values).toEqual(['dog']); request.resolve('dog'); }
    }, async () => { await beginCastFromHand(g, 1, spell.id); });
    expect(g.handSpells[1].map(card => card.id)).toEqual(['fox-one', 'dog']);
    expect(g.decks[1].spellbook.map(card => card.id)).toEqual(['fox-two']);
    expect(availableMana(g, 1)).toBe(before - 3);
  });

  it('operates Battering Ram only in the operator’s region, and can destroy a Monument at its own location', async () => {
    const g = setup();
    const operator = minion(g, 'Ram operator');
    const ram = artifact(g, 'Battering Ram', 1, 1);
    const monument = artifact(g, 'Same location Monument', 1, 1);
    monument.isMonument = true;
    const underground = artifact(g, 'Underground Wall', 1, 1);
    underground.region = 'underground';
    ram.region = 'underground';
    expect(await activateBatteringRam(g, 1, operator.id, ram.id)).toBe(false);
    ram.region = 'surface';
    expect(await activateBatteringRam(g, 1, operator.id, ram.id)).toBe(true);
    expect(operator.tapped).toBe(true);
    expect(g.artifacts).not.toContain(monument);
    expect(g.artifacts).toContain(underground);
  });

  it('sacrifices a Warded Skeleton as an actual cost to summon the physical Wight from the cemetery', async () => {
    const g = setup();
    const skeleton = minion(g, 'Skeleton');
    grantWard(skeleton, 1, g);
    const wight: UnitCard = { id: 'wight', kind: 'Unit', name: 'Barrow Wight', element: 'Earth',
      cost: 2, power: 2, burrowing: true, threshold: { Earth: 1 }, spellcaster: false };
    g.cemetery[1].push(wight);
    expect(await activateBarrowWight(g, 1, skeleton.id)).toBe(true);
    expect(g.board[1][1].units).not.toContain(skeleton);
    expect(g.board[1][1].units).toContainEqual(expect.objectContaining({
      name: 'Barrow Wight', _srcCard: expect.objectContaining({ id: 'wight' }),
    }));
    expect(g.cemetery[1]).not.toContain(wight);
  });

  it('does not let the player decline Battlefield’s mandatory conjure when a valid Weapon is available', async () => {
    const g = setup();
    const battlefield = g.board[1][1].site!;
    battlefield.name = 'Battlefield';
    const sword: Extract<Card, { kind: 'ArtifactCard' }> = {
      id: 'broken-sword', kind: 'ArtifactCard', name: 'Flaming Sword', subTypes: ['Weapon'],
      cost: 2,
    };
    g.cemetery[2].push(sword);
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected the physical Weapon choice');
      expect(request.allowCancel).toBe(false);
      request.resolve(request.options[0].value);
    }, async () => {
      runPlacedSiteGenesisForTest(g, 1, 1, 1, { id: battlefield.id, kind: 'Site', name: battlefield.name, elements: [] });
      await vi.waitFor(() => expect(g.artifacts.some(art => art.name === 'Flaming Sword')).toBe(true));
    });
    expect(g.cemetery[2]).not.toContain(sword);
  });
});
