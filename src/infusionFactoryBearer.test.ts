import { describe, expect, it, vi } from 'vitest';
import {
  activateRiderAction,
  addBearerArtifactActions,
  availableMana,
  beginTurnForTest,
  damageUnit,
  endStartDraw,
  effectiveRanged,
  grantWard,
  isMinionDisabledHere,
  moveUnitTo,
  pickUpArtifacts,
  refreshUnitArtifactPassives,
  resolvePayloadTrebuchetShot,
  runSiteGenesis,
  settleTriggeredWork,
  spendMana,
  startGameForTest,
  syncInfusionFactoryAutomata,
  threshold,
  withLiveGameProviderForTest,
  withModalQueueForTest,
  type Artifact,
  type Card,
  type Game,
  type Token,
  type Unit,
} from './App';
import { runSpell } from './abilities/spells';

function setup(name: string, x = 2, y = 1) {
  const avatar: Extract<Card, { kind: 'Avatar' }> = {
    id: 'sorcerer', kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
  };
  const game = startGameForTest({
    avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  for (const [row, cells] of game.board.entries()) {
    for (const [column, cell] of cells.entries()) {
      cell.site = {
        id: `site-${column}-${row}`, type: 'Site', controller: 1, elements: ['Earth'], isWater: false,
        name: column === 1 && row === 1 ? 'Infusion Factory' : 'Firm Ground',
      };
    }
  }
  const card: Extract<Card, { kind: 'ArtifactCard' }> = { id: 'artifact', kind: 'ArtifactCard', name, cost: 1 };
  const artifact: Artifact = {
    id: card.id, kind: 'Artifact', name, owner: 1, player: null, x, y, region: 'surface', carriedBy: null,
  };
  Object.assign(artifact, { _srcCard: card });
  game.artifacts.push(artifact);
  game.board[y][x].artifacts.push(artifact);
  syncInfusionFactoryAutomata(game);
  const automaton = game.board[y][x].units.find((unit): unit is Token => unit.kind === 'Token');
  return { game, artifact, automaton };
}

function minionAt(game: Game, name: string, player: 1 | 2, x: number, y: number): Token {
  const minion: Token = {
    id: name, name, kind: 'Token', player, x, y, region: 'surface', element: 'Earth',
    power: 1, damage: 0, tapped: false, carrying: [],
  };
  game.board[y][x].units.push(minion);
  return minion;
}

function actionsFor(game: Game, bearer: Unit, update: (next: Game) => void = () => {}) {
  const actions: Parameters<typeof addBearerArtifactActions>[3] = [];
  addBearerArtifactActions(game, bearer, 1, actions, update);
  return actions;
}

const spell: Extract<Card, { kind: 'Spell' }> = {
  id: 'bless', kind: 'Spell', name: 'Bless', element: 'Earth', cost: 3, threshold: {},
};

// Available mana is only displayed for the active seat, unlike affinity.
// Read each seat's mana without advancing the turn or clearing spending.
function manaFor(game: Game, player: 1 | 2) {
  const active = game.turn;
  game.turn = player;
  try {
    return availableMana(game, player);
  } finally {
    game.turn = active;
  }
}

function coreResources(game: Game, player: 1 | 2) {
  return { mana: manaFor(game, player), air: threshold(game, player).Air ?? 0 };
}

async function carryMinion(game: Game, carrier: Token, minion: Token, action: 'pickup' | 'drop') {
  await withModalQueueForTest(request => {
    if (request.kind === 'multi') {
      expect(request.options.map(option => option.value)).toEqual([minion.id]);
      request.resolve([minion.id]);
    } else if (request.kind === 'single') {
      expect(request.options.map(option => option.value)).toEqual([minion.id]);
      request.resolve(minion.id);
    } else throw new Error(request.title);
  }, async () => expect(await activateRiderAction(game, carrier.player, carrier.id, action)).toBe(true));
}

describe('Amethyst Core resources under Infusion Factory', () => {
  it('provides nothing when loose and follows its bearer when picked up as an ordinary artifact', async () => {
    const { game, artifact, automaton } = setup('Amethyst Core', 3, 1);
    game.turn = 2;
    game.board[0][0].site!.controller = 2;
    const bearer = minionAt(game, 'Bearer', 2, 3, 1);
    expect(automaton).toBeUndefined();
    expect(coreResources(game, 1)).toEqual({ mana: 19, air: 0 });
    expect(coreResources(game, 2)).toEqual({ mana: 1, air: 0 });
    await pickUpArtifacts(game, 2, bearer.id);
    expect(artifact).toMatchObject({ owner: 1, carriedBy: bearer.id });
    expect(coreResources(game, 1)).toEqual({ mana: 19, air: 0 });
    expect(coreResources(game, 2)).toEqual({ mana: 2, air: 1 });
  });

  it('immediately credits the animated Core to its new controller after Mesmerism', async () => {
    const { game, artifact, automaton } = setup('Amethyst Core');
    const core = automaton!;
    game.turn = 2;
    game.board[0][0].site!.controller = 2;
    expect(coreResources(game, 1)).toEqual({ mana: 20, air: 1 });
    expect(coreResources(game, 2)).toEqual({ mana: 1, air: 0 });
    spendMana(game, 2, 1);
    await runSpell(game, 2, { name: 'Mesmerism' }, { kind: 'click', x: core.x, y: core.y });
    expect(core.player).toBe(2);
    expect(artifact.owner).toBe(1);
    expect(coreResources(game, 1)).toEqual({ mana: 19, air: 0 });
    expect(coreResources(game, 2)).toEqual({ mana: 1, air: 1 });
    expect(game.artifacts).toEqual([artifact]);
  });

  it.each([['Haast Eagle', 1], ['Stagecoach', 2]] as const)(
    'keeps one source for its controller when carried as a minion by %s', async (name, player) => {
    const { game, artifact, automaton } = setup('Amethyst Core');
    const core = automaton!;
    game.turn = player;
    game.board[0][0].site!.controller = 2;
    const carrier = minionAt(game, name, player, core.x, core.y);
    Object.assign(carrier, { power: 4, atk: 4, def: 4 });
    expect(coreResources(game, 1)).toEqual({ mana: 20, air: 1 });
    await carryMinion(game, carrier, core, 'pickup');
    expect(core).toHaveProperty('_ridingUnitId', carrier.id);
    expect(artifact.carriedBy).toBeNull();
    expect(carrier.carrying).toEqual([]);
    expect(coreResources(game, 1)).toEqual({ mana: 20, air: 1 });
    expect(coreResources(game, 2)).toEqual({ mana: 1, air: 0 });
    expect(game.artifacts).toEqual([artifact]);
  });

  it('provides neither player mana or Air while disabled by Bodach Bogeyman, then resumes on Drop', async () => {
    const { game, artifact, automaton } = setup('Amethyst Core');
    const core = automaton!;
    game.turn = 2;
    game.board[0][0].site!.controller = 2;
    const bodach = minionAt(game, 'Bodach Bogeyman', 2, core.x - 1, core.y);
    Object.assign(bodach, { power: 4, atk: 4, def: 4 });
    // Carry it to a different square that is still adjacent to the Factory.
    await carryMinion(game, bodach, core, 'pickup');
    expect(core).toMatchObject({ x: bodach.x, y: bodach.y, player: 1, _ridingUnitId: bodach.id });
    expect(artifact.carriedBy).toBeNull();
    expect(isMinionDisabledHere(game, core)).toBe(true);
    expect(coreResources(game, 1)).toEqual({ mana: 19, air: 0 });
    expect(coreResources(game, 2)).toEqual({ mana: 1, air: 0 });
    await carryMinion(game, bodach, core, 'drop');
    expect(isMinionDisabledHere(game, core)).toBe(false);
    expect(coreResources(game, 1)).toEqual({ mana: 20, air: 1 });
    expect(coreResources(game, 2)).toEqual({ mana: 1, air: 0 });
    expect(game.artifacts).toEqual([artifact]);
  });
});

describe('Key to the City under Infusion Factory', () => {
  it('gives its current controller one mana and protects only its own minion body', async () => {
    const { game, artifact, automaton } = setup('Key to the City');
    const key = automaton!;
    game.turn = 2;
    game.board[0][0].site!.controller = 2;
    const neighbor = minionAt(game, 'Key Neighbor', 1, key.x, key.y);
    const source = game.board[1][0].site!;

    expect(key.name).toBe('Key to the City Automaton');
    expect([manaFor(game, 1), manaFor(game, 2)]).toEqual([20, 1]);
    damageUnit(game, key, 1, { isDamage: true, sourceSite: source });
    damageUnit(game, neighbor, 1, { isDamage: true, sourceSite: source });
    expect(key.damage).toBe(0);
    expect(neighbor.damage).toBe(1);

    await withModalQueueForTest(request => {
      if (request.kind !== 'single' || request.title !== 'Mesmerism') throw new Error(request.title);
      const target = request.options.find(option => option.label.startsWith(key.name));
      expect(target).toBeDefined();
      request.resolve(target!.value);
    }, () => runSpell(game, 2, { name: 'Mesmerism' }, { kind: 'click', x: key.x, y: key.y }));
    expect(key.player).toBe(2);
    expect(artifact.owner).toBe(1);
    expect([manaFor(game, 1), manaFor(game, 2)]).toEqual([19, 2]);
    damageUnit(game, key, 1, { isDamage: true, sourceSite: source });
    expect(key.damage).toBe(0);
  });

  it('loses its mana and takes Red Desert damage while carried by Bodach, then recovers both effects on Drop', async () => {
    const { game, artifact, automaton } = setup('Key to the City');
    const key = automaton!;
    game.turn = 2;
    // The Factory's own square is adjacent, so the Key stays animated after Pick Up.
    const bodach = minionAt(game, 'Bodach Bogeyman', 2, key.x - 1, key.y);
    Object.assign(bodach, { power: 4, atk: 4, def: 4 });
    const control = minionAt(game, 'Desert Control', 1, bodach.x, bodach.y);
    Object.assign(control, { power: 4, atk: 4, def: 4 });
    const desert: Extract<Card, { kind: 'Site' }> = {
      id: 'red-desert', kind: 'Site', name: 'Red Desert', elements: ['Fire'],
      text: 'Genesis → Deal 1 damage to minions at a nearby site.',
    };
    const desertX = 1, desertY = 0;
    Object.assign(game.board[desertY][desertX].site!, { name: desert.name, controller: 2, elements: desert.elements });
    const scourBodachSite = () => withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error(request.title);
      expect(request.title).toBe('Red Desert');
      const targetTile = bodach.y * game.width + bodach.x + 1;
      const target = request.options.find(option => option.label.endsWith(` @ Tile ${targetTile}`));
      expect(target).toBeDefined();
      request.resolve(target!.value);
    }, () => settleTriggeredWork(game, () => runSiteGenesis(game, 2, desertX, desertY, desert)));

    expect([manaFor(game, 1), manaFor(game, 2)]).toEqual([20, 1]);
    await carryMinion(game, bodach, key, 'pickup');
    syncInfusionFactoryAutomata(game);
    expect(key).toMatchObject({ x: bodach.x, y: bodach.y, player: 1, _ridingUnitId: bodach.id });
    expect(game.board[bodach.y][bodach.x].units).toContain(key);
    expect(isMinionDisabledHere(game, key)).toBe(true);
    expect([manaFor(game, 1), manaFor(game, 2)]).toEqual([19, 1]);

    await scourBodachSite();
    expect([key.damage, bodach.damage, control.damage]).toEqual([1, 1, 1]);
    expect(game.log).toContain('Red Desert — 3 minion(s) take 1 at (2,2) (source (2,1)).');

    await carryMinion(game, bodach, key, 'drop');
    expect(isMinionDisabledHere(game, key)).toBe(false);
    expect([manaFor(game, 1), manaFor(game, 2)]).toEqual([20, 1]);
    const source = game.board[desertY][desertX].site!;
    damageUnit(game, key, 1, { isDamage: true, sourceSite: source });
    expect(key.damage).toBe(1);
    expect(game.artifacts).toEqual([artifact]);
  });

  it('does not blank the abilities of an ordinary Key equipped to a disabled bearer', async () => {
    const { game, artifact, automaton } = setup('Key to the City', 3, 1);
    expect(automaton).toBeUndefined();
    const bearer = minionAt(game, 'Key Bearer', 1, 3, 1);
    await pickUpArtifacts(game, 1, bearer.id);
    expect(artifact.carriedBy).toBe(bearer.id);

    game.turn = 2;
    game.board[0][0].site!.controller = 2;
    const bodach = minionAt(game, 'Bodach Bogeyman', 2, 4, 1);
    Object.assign(bodach, { power: 4, atk: 4, def: 4 });
    await carryMinion(game, bodach, bearer, 'pickup');
    expect(isMinionDisabledHere(game, bearer)).toBe(true);
    expect(artifact.carriedBy).toBe(bearer.id);
    expect([manaFor(game, 1), manaFor(game, 2)]).toEqual([20, 1]);
    damageUnit(game, bearer, 1, { isDamage: true, sourceSite: game.board[0][4].site! });
    expect(bearer.damage).toBe(0);
  });
});

describe('Infusion Factory bearer abilities', () => {
  it('gives Meat Hook to the Automaton itself and taps it to reel in a unit', async () => {
    const { game, artifact, automaton } = setup('Meat Hook');
    const enemy = minionAt(game, 'Enemy', 2, 3, 1);
    const neighbor = minionAt(game, 'Neighbor', 1, 2, 1);
    expect(automaton?.name).toBe('Meat Hook Automaton');
    expect(automaton?.carrying).toEqual([]);
    expect(artifact.carriedBy).toBeNull();
    expect(actionsFor(game, neighbor).find(action => action.label.includes('Meat Hook'))).toBeUndefined();

    const next = await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve('E');
      if (request.kind === 'confirm') request.resolve(false);
    }, () => new Promise<Game>(resolve => {
      const action = actionsFor(game, automaton!, resolve).find(item => item.label === 'Meat Hook — Reel In')!;
      expect(action.disabled).toBe(false);
      action.onClick();
    }));

    expect(next.board[1][2].units).toContainEqual(expect.objectContaining({ id: enemy.id, x: 2, y: 1 }));
    expect(automaton?.tapped).toBe(true);
    expect(neighbor.tapped).toBe(false);
    expect(game.artifacts).toEqual([artifact]);
  });

  it('draws from Wiccan Tools when the Automaton sacrifices itself and records one dead artifact', () => {
    const { game, automaton } = setup('Wiccan Tools');
    game.decks[1].spellbook.push(spell);
    const action = actionsFor(game, automaton!).find(item => item.label === 'Use Wiccan Tools')!;
    expect(action.disabled).toBe(false);
    action.onClick();
    expect(game.artifacts).toEqual([]);
    expect(game.board[1][2].units).toEqual([]);
    expect(game.cemetery[1]).toEqual([expect.objectContaining({ kind: 'ArtifactCard', name: 'Wiccan Tools' })]);
    expect(game.handSpells[1]).toEqual([spell]);
    expect(game.avatars[1]).not.toHaveProperty('_wiccanSpellcasterTurn');
    expect(game).not.toHaveProperty('_wiccanNoThreshold');
  });

  it('lets the Pnakotic Manuscript Automaton draw and take the cost as damage', () => {
    const { game, automaton } = setup('Pnakotic Manuscript');
    game.decks[1].spellbook.push(spell);
    const action = actionsFor(game, automaton!).find(item => item.label === 'Use Pnakotic Manuscript')!;
    expect(action.disabled).toBe(false);
    action.onClick();
    expect(automaton?.tapped).toBe(true);
    expect(game.handSpells[1]).toEqual([spell]);
    expect(game.board[1][2].units).toEqual([]);
    expect(game.cemetery[1]).toEqual([expect.objectContaining({ kind: 'ArtifactCard', name: 'Pnakotic Manuscript' })]);
  });

  it.each(['Mix Aer', 'Mix Aqua', 'Mix Ignis', 'Mix Terra'])('can sacrifice the %s Automaton without giving a different caster the discount', name => {
    const { game, automaton } = setup(name);
    const action = actionsFor(game, automaton!).find(item => item.label === `Sacrifice ${name}`)!;
    expect(action.disabled).toBe(false);
    action.onClick();
    expect(game.artifacts).toEqual([]);
    expect(game.cemetery[1]).toEqual([expect.objectContaining({ kind: 'ArtifactCard', name })]);
    expect(game).not.toHaveProperty('_mixCharges');
  });

  it('taps the Payload Trebuchet Automaton and another ally here when its target is declared', async () => {
    const { game, artifact, automaton } = setup('Payload Trebuchet');
    const helper = minionAt(game, 'Helper', 1, 2, 1);
    const away = minionAt(game, 'Away', 1, 3, 1);
    game.handSpells[1].push(spell);
    const next = await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve(spell.id);
    }, () => new Promise<Game>(resolve => {
      const action = actionsFor(game, automaton!, resolve).find(item => item.label === 'Payload Trebuchet')!;
      expect(action.disabled).toBe(false);
      action.onClick();
    }));
    expect(automaton?.tapped).toBe(false);
    expect(helper.tapped).toBe(false);
    expect(away.tapped).toBe(false);
    expect(artifact.carriedBy).toBeNull();
    expect(next.handSpells[1]).toEqual([spell]);
    expect(next.cemetery[1]).toEqual([]);
    expect(next).toHaveProperty('_pendingPayloadTrebuchet', {
      pid: 1, unitId: automaton?.id, helperId: helper.id, artifactId: artifact.id,
      damage: 3, region: 'surface', cardName: 'Bless',cardId:spell.id,turnNumber:next.turnNumber,
    });
    expect(resolvePayloadTrebuchetShot(next,(next as any)._pendingPayloadTrebuchet,away.x,away.y)).toBe(true);
    expect(next.handSpells[1]).toEqual([]);expect(next.cemetery[1]).toContainEqual(spell);
  });

  it('keeps the card and units untapped if the assistant leaves before the discard selection', async () => {
    const { game, automaton } = setup('Payload Trebuchet');
    const helper = minionAt(game, 'Helper', 1, 2, 1);
    game.handSpells[1].push(spell);
    const next = await withModalQueueForTest(request => {
      if (request.kind !== 'single') return;
      game.board[1][2].units = game.board[1][2].units.filter(unit => unit.id !== helper.id);
      helper.x = 3;
      game.board[1][3].units.push(helper);
      request.resolve(spell.id);
    }, () => new Promise<Game>(resolve => {
      actionsFor(game, automaton!, resolve).find(item => item.label === 'Payload Trebuchet')!.onClick();
    }));
    expect(automaton?.tapped).toBe(false);
    expect(helper.tapped).toBe(false);
    expect(next.handSpells[1]).toEqual([spell]);
    expect(next).not.toHaveProperty('_pendingPayloadTrebuchet');
  });

  it('rejects a cached action after the Factory goes down and leaves diagonal artifacts inanimate', () => {
    const { game, artifact, automaton } = setup('Wiccan Tools');
    const action = actionsFor(game, automaton!).find(item => item.label === 'Use Wiccan Tools')!;
    game.board[1][1].site = null;
    action.onClick();
    expect(game.artifacts).toEqual([artifact]);
    expect(game.cemetery[1]).toEqual([]);
    expect(setup('Meat Hook', 2, 2).automaton).toBeUndefined();
  });

  it('exposes a bearer action on the Factory itself and across a Magellan Globe seam', () => {
    const onFactory = setup('Wiccan Tools', 1, 1);
    expect(actionsFor(onFactory.game, onFactory.automaton!)).toContainEqual(expect.objectContaining({ label: 'Use Wiccan Tools' }));

    const { game, artifact, automaton } = setup('Wiccan Tools', 3, 1);
    expect(automaton).toBeUndefined();
    const edge = game.width - 1;
    game.board[1][1].site!.name = 'Firm Ground';
    game.board[1][0].site!.name = 'Infusion Factory';
    game.board[1][3].artifacts = [];
    artifact.x = edge;
    game.board[1][edge].artifacts.push(artifact);
    game.artifacts.push({ ...artifact, id: 'globe', name: 'Magellan Globe', x: 0, y: 0 });
    syncInfusionFactoryAutomata(game);

    const acrossSeam = game.board[1][edge].units.find(unit => unit.kind === 'Token');
    expect(acrossSeam?.name).toBe('Wiccan Tools Automaton');
    expect(actionsFor(game, acrossSeam as Token)).toContainEqual(expect.objectContaining({ label: 'Use Wiccan Tools' }));
  });

  it('counts four physical artifact rarities for one mandatory Unlikely Alliance draw', async () => {
    const { game } = setup('Wiccan Tools', 2, 2);
    const pieces = [
      ['Wiccan Tools', 'Ordinary'], ['Meat Hook', 'Exceptional'],
      ['Payload Trebuchet', 'Elite'], ['The Pallid Bust', 'Unique'],
    ];
    for (const [name, rarity] of pieces) {
      game.artifacts.push({
        id: name, kind: 'Artifact', name, rarity, owner: 1, player: null, x: 1, y: 1, region: 'surface',
      });
    }
    syncInfusionFactoryAutomata(game);
    game.decks[1].spellbook = Array.from({ length: 4 }, (_, i) => ({ ...spell, id: `spell-${i}` }));
    const alliance = { ...spell, name: 'Unlikely Alliance', spellCode: 'UNLIKELY_ALLIANCE' };
    let prompts = 0;
    await withModalQueueForTest(request => {
      if (request.kind === 'single') {
        prompts++;
        expect(request.allowCancel).toBe(false);
        request.resolve(0);
      }
    }, () => runSpell(game, 1, alliance, { kind: 'immediate' }));
    expect(prompts).toBe(1);
    expect(game.handSpells[1]).toHaveLength(4);
  });

  it('switches one Wardens object between 2 and 5 power and sends its artifact card to the cemetery', () => {
    const { game, artifact, automaton } = setup('Tombstone Wardens');
    Object.assign(artifact, { _animationTimestamp: 2 });
    Object.assign(game.board[1][1].site!, { _animationTimestamp: 1 });
    expect(automaton?.power).toBe(2);
    game.turn = 2;
    syncInfusionFactoryAutomata(game);
    expect(game.board[1][2].units).toEqual([expect.objectContaining({
      id: automaton?.id, name: 'Tombstone Wardens', power: 5, airborne: true,
    })]);
    game.board[1][1].site = null;
    syncInfusionFactoryAutomata(game);
    expect(game.board[1][2].units).toHaveLength(1);
    damageUnit(game, automaton!, 5);
    expect(game.board[1][2].units).toEqual([]);
    expect(game.artifacts).toEqual([]);
    expect(game.cemetery[1]).toEqual([expect.objectContaining({ kind: 'ArtifactCard', name: 'Tombstone Wardens' })]);
  });

  it('taps the native Juggernaut on a mandatory movement and destroys only other minions on arrival', async () => {
    const { game, automaton } = setup('Purge Juggernaut', 3, 1);
    const warded = minionAt(game, 'Warded', 2, 4, 1);
    const victim = minionAt(game, 'Victim', 2, 4, 1);
    grantWard(warded);
    expect(automaton).toMatchObject({ name: 'Purge Juggernaut', power: 4 });
    await withModalQueueForTest(request => {
      if (request.kind === 'single' && request.title === 'Purge Juggernaut') {
        expect(request.allowCancel).toBe(false);
        const byTile = request.options.find(option => option.label === `Tile ${game.width + 5}`);
        expect(byTile).toBeDefined();
        request.resolve(byTile?.value);
      }
    }, async () => {
      beginTurnForTest(game);
      await Promise.resolve();
    });
    expect(automaton).toMatchObject({ x: 4, y: 1, tapped: true });
    expect(game.board[1][4].units.map(unit => unit.id)).toEqual([warded.id, automaton?.id]);
    expect(game.queue).toContainEqual({ type: 'UNIT_DIED', unitId: victim.id, killerIds: [automaton?.id] });
  });

  it('resumes the start-of-turn purge on the published board after the player chooses a tile', async () => {
    const { game, artifact, automaton } = setup('Purge Juggernaut', 2, 2);
    const victim = minionAt(game, 'Search Party', 2, 2, 1);
    let answer: (() => void) | undefined;
    await withModalQueueForTest(request => {
      if (request.kind !== 'single' || request.title !== 'Purge Juggernaut') return;
      const target = request.options.find(option => option.label === 'Tile 8');
      expect(target).toBeDefined();
      answer = () => request.resolve(target?.value);
    }, async () => {
      beginTurnForTest(game);
      expect(answer).toBeDefined();
      const published = structuredClone(game);
      expect(published.phase).toBe('Start');
      endStartDraw(published, 1, 'atlas');
      expect(published.phase).toBe('Start');
      expect(published.winner).toBeNull();
      let syncs = 0;
      await withLiveGameProviderForTest(published, async () => {
        answer?.();
        await vi.waitFor(() => expect(published.log).toContain('Purge Juggernaut moves to Tile 8.'));
      }, () => { syncs++; });
      expect(published.board[1][2].units).toEqual([expect.objectContaining({ id: automaton?.id, tapped: true })]);
      expect(published.artifacts).toContainEqual(expect.objectContaining({ id: artifact.id, x: 2, y: 1 }));
      expect(published.queue).toContainEqual({ type: 'UNIT_DIED', unitId: victim.id, killerIds: [automaton?.id] });
      expect(published.log).toContain('Purge Juggernaut moves to Tile 8.');
      expect(syncs).toBeGreaterThan(0);
      expect(game.board[2][2].units).toContain(automaton);
    });
  });

  it('lets an Avatar throw Meat Hook and a Factory Bull Whip lash a minion on its tile', async () => {
    const hooked = setup('Meat Hook', 3, 3);
    const avatar = hooked.game.avatars[1];
    Object.assign(hooked.artifact, { carriedBy: avatar.id, x: avatar.x, y: avatar.y });
    avatar.carrying.push(hooked.artifact.id);
    const dragged = minionAt(hooked.game, 'Dragged', 2, 3, 3);
    await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve('E');
      if (request.kind === 'confirm') request.resolve(false);
    }, () => new Promise<Game>(resolve => {
      const action = actionsFor(hooked.game, avatar, resolve).find(item => item.label === 'Meat Hook — Reel In')!;
      expect(action.disabled).toBe(false);
      action.onClick();
    }));
    expect(dragged.x).toBe(avatar.x);
    expect(avatar.tapped).toBe(true);

    const whipped = setup('Bull Whip');
    const target = minionAt(whipped.game, 'Co-located', 2, 2, 1);
    target.power = 3;
    await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve(target.id);
    }, () => new Promise<Game>(resolve => {
      const action = actionsFor(whipped.game, whipped.automaton!, resolve).find(item => item.label === 'Lash with Bull Whip')!;
      expect(action.disabled).toBe(false);
      action.onClick();
    }));
    expect(target.damage).toBe(1);
  });

  it('grants Pallid Bust ranged and stacks Peacemaker damage for actual Frog tokens', () => {
    const bust = setup('The Pallid Bust');
    Object.assign(bust.artifact, { _pallidImprint: { ranged: 3, subTypes: ['Mortal'] } });
    refreshUnitArtifactPassives(bust.game, bust.automaton!);
    expect(effectiveRanged(bust.game, bust.automaton!)).toBe(3);

    const crossbow = setup('Peacemaker Arbalest');
    const target = minionAt(crossbow.game, 'Frog', 2, 3, 1);
    Object.assign(target, { power: 6, subTypes: ['Beast'], submerge: true });
    damageUnit(crossbow.game, target, 2, { isRangedStrike: true, sourceUnit: crossbow.automaton });
    expect(target.damage).toBe(4);
  });

  it('reaches the subsurface and grants both Trebuchet participants kill credit', async () => {
    const { game, artifact } = setup('Payload Trebuchet', 3, 1);
    const bearer = minionAt(game, 'Burrower', 1, 3, 1);
    const helper = minionAt(game, 'Assistant', 1, 3, 1);
    const enemy = minionAt(game, 'Subsurface enemy', 2, 4, 1);
    for (const token of [bearer, helper, enemy]) Object.assign(token, { burrowing: true, region: 'underground' });
    Object.assign(artifact, { carriedBy: bearer.id, region: bearer.region });
    bearer.carrying.push(artifact.id);
    game.handSpells[1].push(spell);
    const next = await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve(spell.id);
    }, () => new Promise<Game>(resolve => {
      const action = actionsFor(game, bearer, resolve).find(item => item.label === 'Payload Trebuchet')!;
      expect(action.disabled).toBe(false);
      action.onClick();
    }));
    expect(resolvePayloadTrebuchetShot(next, (next as any)._pendingPayloadTrebuchet, 4, 1)).toBe(true);
    expect(next.queue).toContainEqual({ type: 'UNIT_DIED', unitId: enemy.id, killerIds: [bearer.id, helper.id] });
  });
});

describe('targeted lightning', () => {
  it.each(['ARC_LIGHTNING', 'ZAP'] as const)('enforces Oak precedence and sees Stealth only through the caster’s Crossbow for %s', async code => {
    const { game, artifact: oak } = setup('Blasted Oak', 2, 2);
    const caster = game.avatars[1];
    const elsewhere = minionAt(game, 'Elsewhere', 2, 3, 2);
    const hidden = minionAt(game, 'Hidden', 2, oak.x, oak.y);
    Object.assign(hidden, { power: 5, stealth: true });
    const card = { ...spell, name: code === 'ZAP' ? 'Zap!' : 'Arc Lightning', spellCode: code };
    const click = (target: Unit) => runSpell(game, 1, card, {
      kind: 'click', x: target.x, y: target.y, casterId: caster.id,
    });
    expect(await click(hidden)).toBe(false);
    const crossbow: Artifact = {
      id: 'crossbow', name: 'Truesight Crossbow', kind: 'Artifact',
      player: 1, owner: 1, x: caster.x, y: caster.y, region: caster.region, carriedBy: caster.id,
    };
    game.artifacts.push(crossbow);
    caster.carrying.push(crossbow.id);
    expect(await click(elsewhere)).toBe(false);
    expect(elsewhere.damage).toBe(0);
    expect(await click(hidden)).toBe(true);
    expect(hidden.damage).toBe(code === 'ZAP' ? 1 : 4);
  });

  it('declares and pays all mandatory Oak chains before simultaneously damaging the units', async () => {
    const { game, artifact: oak } = setup('Blasted Oak', 2, 2);
    expect(moveUnitTo(game, game.avatars[1], 2, 3, 'surface')).toBe(true);
    const first = minionAt(game, 'Oak one', 2, oak.x, oak.y);
    const second = minionAt(game, 'Oak two', 2, oak.x, oak.y);
    const optional = minionAt(game, 'Elsewhere', 2, 3, 2);
    for (const unit of [first, second, optional]) unit.power = 5;
    const before = availableMana(game, 1);
    const prompts: Array<{ options: unknown[]; allowCancel?: boolean }> = [];
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') return;
      prompts.push(request);
      expect(first.damage).toBe(0);
      expect(second.damage).toBe(0);
      if (prompts.length === 1) request.resolve(first.id);
      else if (prompts.length === 2) {
        expect(request.allowCancel).toBe(false);
        expect(request.options.map(option => option.value)).toEqual([second.id]);
        request.resolve(second.id);
      } else request.resolve(null);
    }, () => runSpell(game, 1, { ...spell, name: 'Chain Lightning', spellCode: 'CHAIN_LIGHTNING' }, {
      kind: 'click', x: oak.x, y: oak.y,
    }));
    expect(prompts).toHaveLength(3);
    expect([first.damage, second.damage, optional.damage]).toEqual([2, 2, 0]);
    expect(availableMana(game, 1)).toBe(before - 2);
  });
});
