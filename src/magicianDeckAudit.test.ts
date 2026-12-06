import { describe, expect, it, vi } from 'vitest';
import {
  addBearerArtifactActions, beginCastFromHand, completeMulligan, constructedDeckWarnings, drawSiteInstead, endStartDraw,
  handleUnitSummoned, peekCradleOfEtherrum, prioritizeBlastedOakTargets, publicHandSummary, redactHiddenCardZones, resolveMoveAndAttack,
  resolvePendingPlayOnCell, startGameForTest, startGameWithConfig, tapAvatarForSite, unitCanCastElement,
  usePnakoticManuscript, withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';
import { setupForPeer } from './net/mpClient';
import type { MpPlayerSetupWire } from './net/mpTypes';

const magician: Extract<Card, { kind: 'Avatar' }> = {
  id: 'magician', name: 'Magician', code: 'MAGICIAN', kind: 'Avatar', element: 'Earth', power: 1, life: 20,
};
const sorcerer: typeof magician = { ...magician, id: 'sorcerer', name: 'Sorcerer', code: 'SORCERER' };
const avatars = { 1: { card: magician }, 2: { card: sorcerer } };
const siteCard = (id: string, name = 'Algae Bloom'): Extract<Card, { kind: 'Site' }> => ({
  id, name, kind: 'Site', elements: ['Water'],
});
const bolt = (id: string, threshold: Extract<Card, { kind: 'Spell' }>['threshold'] = { Air: 1 }): Extract<Card, { kind: 'Spell' }> => ({
  id, name: 'Lightning Bolt', kind: 'Spell', spellCode: 'LIGHTNING_BOLT', element: 'Air', cost: 1, threshold,
});

function setup() {
  const game = startGameForTest({ avatars, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  for (const [y, row] of game.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, name: 'Steppe', type: 'Site', controller: 1, elements: ['Earth'], isWater: false };
  }
  return game;
}

function addUnit(game: Game, id: string, x: number, y: number, changes: Partial<Token> = {}) {
  const unit: Token = { id, name: id, kind: 'Token', player: 2, x, y, region: 'surface', element: 'Earth',
    power: 1, def: 12, damage: 0, tapped: true, carrying: [], ...changes };
  game.board[y][x].units.push(unit);
  return unit;
}

function addArtifact(game: Game, name: string, x: number, y: number, carrier?: Token | Game['avatars'][1]) {
  const artifact: Artifact = { id: name, name, kind: 'Artifact', player: 1, owner: 1, x, y, region: 'surface', carriedBy: carrier?.id };
  if (carrier) {
    carrier.carrying ??= [];
    carrier.carrying.push(artifact.id);
  } else {
    game.board[y][x].artifacts.push(artifact);
  }
  game.artifacts.push(artifact);
  return artifact;
}

describe('Magician mixed Spellbook', () => {
  it('bottoms a selected Site in the mixed book and draws the actual next card', () => {
    const selected = siteCard('site-in-opening');
    const next = bolt('next-card');
    const otherSites = Array.from({ length: 3 }, (_, i) => siteCard(`other-site-${i}`));
    const otherSpells = Array.from({ length: 3 }, (_, i) => bolt(`other-spell-${i}`));
    const opening = startGameWithConfig({ avatars, decks: {
      1: { atlas: [], spellbook: [selected, ...otherSites, ...otherSpells, next] },
      2: { atlas: otherSites, spellbook: otherSpells },
    } }, 'human', { shuffleDecks: false });

    (opening as any)._pendingMulligan.atlas.find((entry: {id: string}) => entry.id === selected.id).mulligan = true;
    const hidden = structuredClone(opening);
    redactHiddenCardZones(hidden, 2);
    expect(hidden.handAtlas[1]).toEqual([]);
    expect(hidden.handSpells[1]).toHaveLength(7);
    expect((hidden as any)._pendingMulligan.atlas).toEqual([]);
    expect((hidden as any)._pendingMulligan.spells).toHaveLength(7);

    completeMulligan(opening, 'mulligan');
    expect(opening.decks[1].atlas).toEqual([]);
    expect(opening.decks[1].spellbook.map(card => card.id)).toEqual([selected.id]);
    expect(opening.handAtlas[1].map(card => card.id)).toEqual(otherSites.map(card => card.id));
    expect(opening.handSpells[1].some(card => card.id === next.id)).toBe(true);
    expect(opening.log).toContain('P1 mulligans 1 card from their Spellbook.');
  });

  it('rejects Atlas choices while preserving play of Sites drawn from the Spellbook', () => {
    const game = setup();
    game.decks[1].spellbook.push(siteCard('top-site'));
    game.phase = 'Start';
    endStartDraw(game, 1, 'atlas');
    expect(game.phase).toBe('Start');
    expect(game.winner).toBeNull();
    endStartDraw(game, 1, 'spells');
    expect(game.handAtlas[1][0]?.id).toBe('top-site');
    tapAvatarForSite(game, 1);
    drawSiteInstead(game, 1);
    expect(game.winner).toBeNull();
    expect((game as any)._pendingSiteMode.pid).toBe(1);
  });

  it('counts a sixty-card mixed deck while still enforcing rarity and Collection limits', () => {
    const atlas = Array.from({ length: 24 }, (_, i) => siteCard(`site-${i}`, `Site ${i}`));
    const spellbook = Array.from({ length: 36 }, (_, i) => ({ ...bolt(`spell-${i}`), name: `Spell ${i}` }));
    expect(constructedDeckWarnings({ atlas, spellbook, avatar: magician })).toEqual([]);
    expect(constructedDeckWarnings({ atlas, spellbook: spellbook.slice(1), avatar: magician })).toContain(
      'Magician’s mixed Spellbook has 59 cards (needs at least 60).',
    );

    const unique = { ...siteCard('one-copy', 'Unique Test Site'), rarity: 'Unique' as const };
    expect(constructedDeckWarnings({ atlas: [...atlas, unique], spellbook, collection: Array(11).fill(unique), avatar: magician })).toEqual([
      'Collection may have up to 10 cards (currently 11).',
      'Too many copies of Unique Test Site (12/1).',
    ]);
  });

  it('keeps ordinary hand backs public, Magician’s split private, and both deck faces covered', () => {
    const game = setup();
    for (const pid of [1, 2] as const) {
      game.handAtlas[pid].push(siteCard(`hand-site-${pid}`));
      game.handSpells[pid].push(bolt(`hand-spell-${pid}`));
      game.decks[pid].spellbook.push(bolt(`deck-spell-${pid}`));
    }
    game.decks[2].atlas.push(siteCard('deck-site-2'));
    expect(publicHandSummary(game, 1)).toBe('Hand · 2 cards');
    expect(publicHandSummary(game, 2)).toBe('Hand · 1 Site, 1 spell');
    const forMagician = structuredClone(game);
    redactHiddenCardZones(forMagician, 1);
    expect(forMagician.handAtlas[1][0]?.id).toBe('hand-site-1');
    expect(forMagician.handAtlas[2].map(card => card.kind)).toEqual(['Site']);
    expect(forMagician.handSpells[2].map(card => card.kind)).toEqual(['Spell']);
    expect(forMagician.decks[1].spellbook[0]?.id).toMatch(/^hidden_/);
    expect(forMagician.decks[2].atlas[0]?.id).toMatch(/^hidden_/);

    const forSorcerer = structuredClone(game);
    redactHiddenCardZones(forSorcerer, 2);
    expect(forSorcerer.handAtlas[1]).toHaveLength(0);
    expect(forSorcerer.handSpells[1].map(card => card.name)).toEqual(['Hidden Card', 'Hidden Card']);
    expect(publicHandSummary(forSorcerer, 1)).toBe('Hand · 2 cards');
    expect(forSorcerer.handSpells[2][0]?.id).toBe('hand-spell-2');
    expect(forSorcerer.decks[2].atlas[0]?.id).toMatch(/^hidden_/);
    expect(game.decks[2].atlas[0]?.id).toBe('deck-site-2');
  });

  it('announces the host’s public lobby details without sending any deck or Collection faces', () => {
    const setup: MpPlayerSetupWire = {
      avatarName: 'Magician', handle: 'Host', supportsRematch: true,
      atlasNames: ['Secret Site'], spellNames: ['Secret Spell'],
      collectionNames: ['Secret Collection Card'], collectionPrintingSlugs: ['secret-printing'],
    };
    const guestView = setupForPeer(setup, 'host');
    expect(guestView).toMatchObject({ avatarName: 'Magician', handle: 'Host', supportsRematch: true, atlasNames: [], spellNames: [] });
    expect(guestView).not.toHaveProperty('collectionNames');
    expect(guestView).not.toHaveProperty('collectionPrintingSlugs');
    expect(setupForPeer(setup, 'join')).toBe(setup);
  });

  it('preserves the Atlas face Pathfinder explicitly revealed for a pending play', () => {
    const game = setup();
    game.decks[2].atlas.push(siteCard('revealed-top'), siteCard('unrevealed-next'));
    Object.assign(game, { _pendingSiteMode: { pid: 2, cardId: 'revealed-top', source: 'pathfinder' } });
    redactHiddenCardZones(game, 1);
    expect(game.decks[2].atlas.map(card => card.id)).toEqual(['revealed-top', 'hidden_2_atlas_deck_1']);
  });

  it('exposes only the top of both Spellbooks while Doomsday Cult is active', () => {
    const game = setup();
    addUnit(game, 'Doomsday Cult', 1, 1);
    for (const pid of [1, 2] as const) {
      game.decks[pid].spellbook.push(bolt(`public-top-${pid}`), bolt(`secret-second-${pid}`));
    }

    redactHiddenCardZones(game, null);
    expect(game.decks[1].spellbook.map(card => card.id)).toEqual(['public-top-1', 'hidden_1_spellbook_deck_1']);
    expect(game.decks[2].spellbook.map(card => card.id)).toEqual(['public-top-2', 'hidden_2_spellbook_deck_1']);
  });

  it('lets Pith Imp count and choose only spells from Magician’s mixed hand', () => {
    const game = setup();
    game.handAtlas[1].push(siteCard('kept-site'));
    game.handSpells[1].push(bolt('stolen-spell'));
    const imp = addUnit(game, 'Pith Imp', 1, 1);
    handleUnitSummoned(game, 2, imp, { id: 'imp-card', name: 'Pith Imp', element: 'Air', kind: 'Unit', cost: 1, threshold: {}, spellcaster: false });
    expect(game.handAtlas[1][0]?.id).toBe('kept-site');
    expect(game.handSpells[1]).toEqual([]);
    expect(game.log).toContain('Pith Imp — Magician has 1 spell in hand.');

    const view = structuredClone(game);
    redactHiddenCardZones(view, 1);
    const publishedImp = view.board[1][1].units.find(unit => unit.id === imp.id);
    expect(publishedImp).toHaveProperty('_pithImpStolen.card.name', 'Hidden Card');
    expect(imp).toHaveProperty('_pithImpStolen.card.id', 'stolen-spell');
  });

  it('has Sisters of Avalon draw even when Magician holds only Sites', () => {
    const game = setup();
    game.handAtlas[1].push(siteCard('kept-site'));
    game.decks[1].spellbook.push(siteCard('next-site'));
    const sisters = addUnit(game, 'Sisters of Avalon', 1, 1, { player: 1 });
    handleUnitSummoned(game, 1, sisters, { id: 'sisters-card', name: sisters.name, element: 'Air', kind: 'Unit', cost: 1, threshold: {}, spellcaster: false });
    expect(game.handAtlas[1].map(card => card.id)).toEqual(['kept-site', 'next-site']);
    expect(game.cemetery[1]).toEqual([]);
  });

  it('routes Pnakotic sites to the playable hand and honors Garden of Eden', () => {
    const game = setup();
    const bearer = game.avatars[1];
    addArtifact(game, 'Pnakotic Manuscript', bearer.x, bearer.y, bearer);
    game.decks[1].spellbook.push(siteCard('top-site'), bolt('next-card'));
    game.board[1][1].site!.name = 'Garden of Eden';

    usePnakoticManuscript(game, 1, bearer.id);
    expect(game.handAtlas[1][0]?.id).toBe('top-site');
    expect(game.handSpells[1]).toEqual([]);
    expect(bearer.tapped).toBe(true);
    bearer.tapped = false;
    usePnakoticManuscript(game, 1, bearer.id);
    expect(game.decks[1].spellbook[0]?.id).toBe('next-card');
    expect(game.handSpells[1]).toEqual([]);
  });

  it('lets Cradle privately look at the same Spellbook top during End', async () => {
    const game = setup();
    const bearer = game.avatars[1];
    const cradle = addArtifact(game, 'Cradle of Etherrum', bearer.x, bearer.y, bearer);
    game.decks[1].spellbook.push(siteCard('secret-site', 'Secret Test Site'));
    game.phase = 'End';

    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'alert') throw new Error(`Unexpected prompt ${prompt.kind}`);
      expect(prompt.message).toContain('Secret Test Site');
      prompt.resolve();
    }, async () => expect(await peekCradleOfEtherrum(game, 1, cradle.id)).toBe(true));
    expect(game.log.some(line => line.includes('Secret Test Site'))).toBe(false);
    expect(game.decks[1].spellbook[0]?.id).toBe('secret-site');
  });
});

describe('deck-specific target and casting rules', () => {
  it('has Stone Rain disclose the Site count and use Blasted Oak’s Site when it is in range', async () => {
    const game = setup();
    const oak = addArtifact(game, 'Blasted Oak', 2, 2);
    const outside = addUnit(game, 'Alternative target', 3, 3);
    const exposed = addUnit(game, 'Unit by Oak', 2, 2);
    const stoneRain = { ...bolt('stone-rain', {}), name: 'Stone Rain', spellCode: 'STONE_RAIN', element: 'Earth' as const };
    game.handSpells[1].push(stoneRain);
    game.handAtlas[1].push(siteCard('site-one'), siteCard('site-two'));
    Object.assign(game, { _cpuPlayerIds: [1] });

    await beginCastFromHand(game, 1, stoneRain.id);
    await resolvePendingPlayOnCell(game, outside.x, outside.y);
    expect(outside.damage).toBe(0);
    expect(game.handSpells[1]).toContain(stoneRain);
    await beginCastFromHand(game, 1, stoneRain.id);
    await resolvePendingPlayOnCell(game, oak.x, oak.y);
    expect(exposed.damage).toBe(2);
    expect(game.log).toContain('Stone Rain — Player 1 has 2 Sites in hand.');
  });

  it('grants Wiccan threshold freedom to the selected Spellcaster alone', async () => {
    const game = setup();
    const bearer = addUnit(game, 'Tools bearer', 2, 2, { player: 1, tapped: false });
    const enemy = addUnit(game, 'Lightning target', 3, 2);
    addArtifact(game, 'Wiccan Tools', 2, 2, bearer);
    const actions: Parameters<typeof addBearerArtifactActions>[3] = [];
    addBearerArtifactActions(game, bearer, 1, actions, () => {});
    actions.find(action => action.label === 'Use Wiccan Tools')!.onClick();
    expect(unitCanCastElement(game, bearer, 'Air', { Air: 1 })).toBe(true);

    const spell = bolt('below-threshold');
    game.handSpells[1].push(spell);
    Object.assign(game, { _cpuPlayerIds: [1] });
    await beginCastFromHand(game, 1, spell.id);
    (game as any)._pendingPlay.forcedCasterId = game.avatars[1].id;
    await resolvePendingPlayOnCell(game, enemy.x, enemy.y);
    expect(enemy.damage).toBe(0);
    expect(game.handSpells[1]).toContain(spell);

    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, enemy.x, enemy.y);
    expect(enemy.damage).toBe(3);
    expect(game.cemetery[1].some(card => card.id === spell.id)).toBe(true);
    expect((game as any)._lastCasterId).toBe(bearer.id);
  });

  it('restricts Lightning Bolt to Oak’s location without restricting the random unit', async () => {
    const game = setup();
    const oak = addArtifact(game, 'Blasted Oak', 1, 1);
    const other = addUnit(game, 'Distant enemy', 3, 3);
    const first = addUnit(game, 'First enemy', 1, 1);
    const second = addUnit(game, 'Stealthed enemy', 1, 1, { stealth: true });
    const spell = bolt('oak-bolt', { Air: 0 });
    game.handSpells[1].push(spell);
    Object.assign(game, { _cpuPlayerIds: [1] });
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, other.x, other.y);
    expect(other.damage).toBe(0);
    expect(game.handSpells[1]).toContain(spell);

    await beginCastFromHand(game, 1, spell.id);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.95);
    try {
      await resolvePendingPlayOnCell(game, oak.x, oak.y);
    } finally {
      random.mockRestore();
    }
    expect(first.damage).toBe(0);
    expect(second.damage).toBe(3);
    expect(game.cemetery[1].some(card => card.id === spell.id)).toBe(true);
  });

  it('prefers targeting Oak itself over its Site, location, and other occupants', () => {
    const game = setup();
    const oak = addArtifact(game, 'Blasted Oak', 1, 1);
    const ordinary = addArtifact(game, 'Other artifact', 1, 1);
    const targets = [ordinary, oak, { ...ordinary, kind: 'location' as const, id: 'location' }];
    expect(prioritizeBlastedOakTargets(game, targets, target => ({ ...target, kind: target.kind === 'Artifact' ? 'artifact' : 'location' }))).toEqual([oak]);
  });

  it('lets only the Crossbow bearer declare an attack against a Stealthed enemy', async () => {
    const game = setup();
    const bearer = game.avatars[1];
    const target = addUnit(game, 'Stealthed defender', 2, 2, { stealth: true });
    addArtifact(game, 'Truesight Crossbow', bearer.x, bearer.y, bearer);
    const prompts: string[] = [];
    await withModalQueueForTest(prompt => {
      prompts.push(prompt.title);
      if (prompt.kind !== 'confirm') throw new Error(`Unexpected prompt ${prompt.kind}`);
      prompt.resolve(true);
    }, () => resolveMoveAndAttack(game, 1, bearer.id, { x: 2, y: 2, region: 'surface' }, { preferredTargetUnitId: target.id }));
    expect(prompts.some(title => title.includes('Confirm Attack'))).toBe(true);
    expect(target.damage).toBe(1);
  });

  it('allows a Crossbow bearer to defend against a Stealth attack', async () => {
    const game = setup();
    const attacker = addUnit(game, 'Stealth attacker', 2, 3, { player: 1, tapped: false, stealth: true });
    const target = addUnit(game, 'Original target', 2, 2);
    const defender = addUnit(game, 'Crossbow defender', 1, 2, { tapped: false });
    addArtifact(game, 'Truesight Crossbow', defender.x, defender.y, defender);
    await withModalQueueForTest(prompt => {
      if (prompt.kind === 'confirm') prompt.resolve(prompt.title !== 'Defender Option');
      else if (prompt.kind === 'multi' && prompt.title === 'Defend') {
        expect(prompt.options).toHaveLength(1);
        prompt.resolve([prompt.options[0].value]);
      } else throw new Error(`Unexpected prompt ${prompt.title}`);
    }, () => resolveMoveAndAttack(game, 1, attacker.id, { x: 2, y: 2, region: 'surface' }, { preferredTargetUnitId: target.id }));
    expect(target.damage).toBe(0);
    expect(defender.tapped).toBe(true);
    expect(defender.damage).toBe(1);
  });

  it('allows a Crossbow bearer to intercept a Stealthed mover', async () => {
    const game = setup();
    const mover = addUnit(game, 'Stealth mover', 2, 3, { player: 1, tapped: false, stealth: true });
    const interceptor = addUnit(game, 'Crossbow interceptor', 2, 2, { tapped: false });
    addArtifact(game, 'Truesight Crossbow', interceptor.x, interceptor.y, interceptor);
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'single' || prompt.title !== 'Intercept') throw new Error(`Unexpected prompt ${prompt.title}`);
      prompt.resolve(prompt.options[0].value);
    }, () => resolveMoveAndAttack(game, 1, mover.id, { x: 2, y: 2, region: 'surface' }, { skipAttack: true }));
    expect(interceptor.tapped).toBe(true);
    expect(mover.damage).toBe(1);
  });
});
