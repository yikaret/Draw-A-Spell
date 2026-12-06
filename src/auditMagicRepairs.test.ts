import { describe, expect, it } from 'vitest';
import {
  addBearerArtifactActions, availableMana, beginCastFromHand, endTurnForTest, grantWard, resolvePendingPlayOnCell, spellLocationWithinSteps,
  startGameForTest, withModalQueueForTest, type Artifact, type Card, type Game, type Site, type Token,
} from './App';
import { runSpell } from './abilities/spells';
import { trackAuraSourceCard } from './aura.helpers';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, name: 'Sorcerer', kind: 'Avatar', element: 'Air', power: 1, life: 20, code: 'SORCERER',
});

const magic = (name: string): Extract<Card, { kind: 'Spell' }> => ({
  name, id: name, kind: 'Spell', element: 'Air', threshold: {}, cost: 0,
});

const atlas = (name: string): Extract<Card, { kind: 'Site' }> => ({
  name, id: name, kind: 'Site', elements: [],
});

function setup(): Game {
  const game = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.phase = 'Main';
  game.turn = 1;
  game.viewRegion = 'surface';
  game.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', isWater: false, controller: 1, elements: [] };
  }));
  return game;
}

function unit(g: Game, name: string, x: number, y: number, player: 1 | 2): Token {
  const entry: Token = {
    id: name, name, x, y, player, kind: 'Token', element: 'Air', carrying: [], region: 'surface',
    power: 2, atk: 2, def: 10, damage: 0, tapped: player === 2,
  };
  g.board[y][x].units.push(entry);
  return entry;
}

describe('card audit spell and launcher rules', () => {
  it('declares Blasted Oak before other Bury targets and keeps mana and the card when the player clicks elsewhere', async () => {
    const game = setup();
    Object.assign(game, { _cpuPlayerIds: [1] });
    const bystander = unit(game, 'Bystander', 1, 1, 2);
    const oak: Artifact = {
      id: 'oak', kind: 'Artifact', name: 'Blasted Oak', owner: 2, player: 2, x: 4, y: 3,
      region: 'surface', carriedBy: null, isMonument: true,
    };
    game.artifacts.push(oak);
    game.board[oak.y][oak.x].artifacts.push(oak);
    const spell = { ...magic('Bury'), cost: 3 };
    game.handSpells[1].push(spell);
    const mana = availableMana(game, 1);
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, bystander.x, bystander.y);
    expect(game.handSpells[1]).toContain(spell);
    expect(availableMana(game, 1)).toBe(mana);

    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, oak.x, oak.y);
    expect(oak.region).toBe('underground');
    expect(bystander.region).toBe('surface');
    expect(game.handSpells[1]).not.toContain(spell);
    expect(availableMana(game, 1)).toBe(mana - 3);
  });

  it('lets Truesight declare a stealthed enemy for Bury and breaks that enemy’s Ward first', async () => {
    const game = setup();
    Object.assign(game, { _cpuPlayerIds: [1] });
    const foe = unit(game, 'Stealthed foe', 1, 1, 2);
    foe.stealth = true;
    foe.burrowing = true;
    grantWard(foe);
    const spell = { ...magic('Bury'), cost: 3 };
    game.handSpells[1].push(spell);
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, foe.x, foe.y);
    expect(game.handSpells[1]).toContain(spell);

    const caster = game.avatars[1];
    const crossbow: Artifact = {
      id: 'truesight', kind: 'Artifact', name: 'Truesight Crossbow', owner: 1, player: 1, x: caster.x, y: caster.y,
      region: caster.region, carriedBy: caster.id,
    };
    game.artifacts.push(crossbow);
    caster.carrying.push(crossbow.id);
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, foe.x, foe.y);
    expect(foe.region).toBe('surface');
    expect(game.log).toContain('Ward breaks to protect Stealthed foe from Bury.');
    expect(game.handSpells[1]).not.toContain(spell);

    expect(await runSpell(game, 1, magic('Bury'), { kind: 'click', x: foe.x, y: foe.y, casterId: caster.id })).toBe(true);
    expect(foe.region).toBe('underground');
  });

  it('declares Bury before spending mana and leaves both targets alone when the player cancels', async () => {
    const game = setup();
    const first = unit(game, 'First minion', 1, 1, 2);
    const second = unit(game, 'Second minion', 1, 1, 2);
    const spell = { ...magic('Bury'), cost: 3 };
    game.handSpells[1].push(spell);
    const mana = availableMana(game, 1);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') request.resolve(true);
      if (request.kind === 'single') {
        expect(request.options.map(option => option.label)).toEqual([first.name, second.name]);
        expect(availableMana(game, 1)).toBe(mana);
        request.resolve(null);
      }
    }, async () => {
      await beginCastFromHand(game, 1, spell.id);
      await resolvePendingPlayOnCell(game, first.x, first.y);
    });
    expect(game.handSpells[1]).toContain(spell);
    expect(availableMana(game, 1)).toBe(mana);
    expect(first.region).toBe('surface');
    expect(second.region).toBe('surface');
  });

  it('leaves a Water target on the surface and buries an artifact separately from its bearer', async () => {
    const game = setup();
    const foe = unit(game, 'Bearer', 1, 1, 2);
    const item: Artifact = {
      id: 'item', kind: 'Artifact', name: 'Carried item', owner: 2, player: 2, x: foe.x, y: foe.y,
      region: foe.region, carriedBy: foe.id,
    };
    game.artifacts.push(item);
    foe.carrying.push(item.id);
    const tile = game.board[foe.y][foe.x];
    const buryItem = () => withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve(request.options.find(option => option.label === item.name)?.value);
    }, () => runSpell(game, 1, magic('Bury'), { kind: 'click', x: foe.x, y: foe.y }));
    tile.site!.isWater = true;
    expect(await buryItem()).toBe(true);
    expect(item).toMatchObject({ carriedBy: foe.id, region: 'surface' });
    tile.site!.isWater = false;
    expect(await buryItem()).toBe(true);
    expect(foe.region).toBe('surface');
    expect(foe.carrying).toEqual([]);
    expect(item).toMatchObject({ carriedBy: null, region: 'underground' });
    expect(tile.artifacts).toContain(item);
  });

  it('rejects targets across regions and kills a minion without Burrowing after moving it underground', async () => {
    const game = setup();
    const foe = unit(game, 'Surface minion', 1, 1, 2);
    Object.assign(foe, { _srcCard: { id: 'surface-card', kind: 'Unit', name: foe.name } });
    expect(await runSpell(game, 1, magic('Bury'), {
      kind: 'click', x: foe.x, y: foe.y, targetRegion: 'underground', casterId: game.avatars[1].id,
    })).toBe(false);
    expect(await runSpell(game, 1, magic('Bury'), { kind: 'click', x: foe.x, y: foe.y })).toBe(true);
    expect(foe.region).toBe('underground');
    expect(game.board[foe.y][foe.x].units).not.toContain(foe);
    expect(game.cemetery[2].map(card => card.id)).toContain('surface-card');
  });

  it('burrows the full oversized footprint only when all its sites are land', async () => {
    const game = setup();
    const giant = unit(game, 'Mountain Giant', 1, 1, 2);
    const footprint = [[1, 1], [2, 1], [1, 2], [2, 2]];
    Object.assign(giant, {
      burrowing: true, size2x2: true,
      _multiTileLocations: footprint.map(([x, y]) => ({ x, y, region: 'surface' })),
    });
    const buryPart = () => runSpell(game, 1, magic('Bury'), { kind: 'click', x: 2, y: 2 });
    const terrain = game.board[1][2].site!;
    terrain.isWater = true;
    expect(await buryPart()).toBe(true);
    expect(giant.region).toBe('surface');
    terrain.isWater = false;
    expect(await buryPart()).toBe(true);
    expect(giant.region).toBe('underground');
    expect(giant).toMatchObject({ _multiTileLocations: footprint.map(([x, y]) => ({ x, y, region: 'underground' })) });
  });

  it('lets Ring of Morrigan take Ward before Bury resolves', async () => {
    const game = setup();
    Object.assign(game, { _cpuPlayerIds: [1] });
    const caster = game.avatars[1];
    const foe = unit(game, 'Warded burrower', caster.x - 1, caster.y, 2);
    foe.burrowing = true;
    grantWard(foe);
    const ring: Artifact = {
      id: 'ring', kind: 'Artifact', name: 'Ring of Morrigan', owner: 1, player: 1, x: caster.x, y: caster.y,
      region: caster.region, carriedBy: caster.id,
    };
    game.artifacts.push(ring);
    caster.carrying.push(ring.id);
    const spell = { ...magic('Bury'), cost: 3 };
    game.handSpells[1].push(spell);
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, foe.x, foe.y);
    expect(foe).toMatchObject({ region: 'underground', damage: 0 });
    expect(game.log.some(entry => entry.startsWith('Ring of Morrigan breaks') && entry.includes('no life is gained'))).toBe(true);
  });

  it('keeps Bury spent when Sturmgeist removes its caster before resolution', async () => {
    const game = setup();
    Object.assign(game, { _cpuPlayerIds: [1] });
    const caster = unit(game, 'Fragile caster', 1, 1, 1);
    caster.spellcaster = true;
    caster.def = 1;
    unit(game, 'Sturmgeist', 2, 1, 2);
    const foe = unit(game, 'Burrowing foe', 4, 3, 2);
    foe.burrowing = true;
    const spell = { ...magic('Bury'), cost: 3, _exclusiveToUnitId: caster.id };
    game.handSpells[1].push(spell);
    const mana = availableMana(game, 1);
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, foe.x, foe.y);
    expect(game.board[caster.y][caster.x].units).not.toContain(caster);
    expect(foe.region).toBe('surface');
    expect(game.handSpells[1]).not.toContain(spell);
    expect(availableMana(game, 1)).toBe(mana - 3);
  });

  it.each(['Dispel', 'Disenchant'])('%s enforces Blasted Oak only when its location is within range', async name => {
    const game = setup();
    Object.assign(game, { _cpuPlayerIds: [1] });
    const oak: Artifact = {
      id: 'oak', name: 'Blasted Oak', kind: 'Artifact', owner: 2, player: 2, x: 3, y: 3,
      region: 'surface', carriedBy: null, isMonument: true,
    };
    const target: Artifact = {
      id: 'other', name: 'Other artifact', kind: 'Artifact', owner: 2, player: 2, x: 4, y: 3,
      region: 'surface', carriedBy: null,
    };
    game.artifacts.push(oak, target);
    const spell = { ...magic(name), cost: 1 };
    game.handSpells[1].push(spell);
    const mana = availableMana(game, 1);
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, target.x, target.y);
    expect(game.handSpells[1]).toContain(spell);
    expect(game.artifacts).toContain(target);
    expect(availableMana(game, 1)).toBe(mana);

    oak.x = 0;
    oak.y = 0;
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, target.x, target.y);
    expect(game.handSpells[1]).not.toContain(spell);
    expect(game.artifacts).not.toContain(target);
    expect(game.artifacts).toContain(oak);
    expect(availableMana(game, 1)).toBe(mana - 1);
  });

  it('keeps the Site discard and mana when Craterize targets away from Blasted Oak', async () => {
    const game = setup();
    Object.assign(game, { _cpuPlayerIds: [1] });
    game.board[1][1].site!.controller = 2;
    const oak: Artifact = {
      id: 'oak', name: 'Blasted Oak', kind: 'Artifact', owner: 2, player: 2, x: 1, y: 1,
      region: 'underground', carriedBy: null, isMonument: true,
    };
    game.artifacts.push(oak);
    const spell = { ...magic('Craterize'), cost: 2, element: 'Earth' as const };
    const discarded = atlas('Additional cost');
    game.handSpells[1].push(spell);
    game.handAtlas[1].push(discarded);
    const mana = availableMana(game, 1);
    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, 4, 3);
    expect(game.board[3][4].site?.rubble).toBeFalsy();
    expect(game.handSpells[1]).toContain(spell);
    expect(game.handAtlas[1]).toContain(discarded);
    expect(availableMana(game, 1)).toBe(mana);

    await beginCastFromHand(game, 1, spell.id);
    await resolvePendingPlayOnCell(game, 1, 1);
    expect(game.board[1][1].site?.rubble).toBe(true);
    expect(game.handSpells[1]).not.toContain(spell);
    expect(game.handAtlas[1]).not.toContain(discarded);
    expect(availableMana(game, 1)).toBe(mana - 2);
  });

  it.each(['Joust!', 'Fire Harpoons!', 'Backstab', 'Duel', 'Shatter Strike'])(
    '%s rejects a diagonal-only relationship during a normal hand cast',
    async name => {
      const game = setup();
      const ally = unit(game, 'Allied minion', 0, 1, 1);
      const enemy = unit(game, 'Enemy minion', 1, 2, 2);
      game.board[enemy.y][enemy.x].site!.isWater = true;
      ally.spellcaster = true;
      game.handSpells[1].push(magic(name));

      await withModalQueueForTest(request => {
        if (request.kind === 'confirm') request.resolve(true);
        if (request.kind === 'single') request.resolve(
          request.options.find(option => option.label.includes(ally.name))?.value ?? request.options[0].value,
        );
      }, async () => {
        await beginCastFromHand(game, 1, name);
        expect(game.handSpells[1]).toContainEqual(expect.objectContaining({ name }));
        const destination = name === 'Duel' ? ally : enemy;
        await resolvePendingPlayOnCell(game, destination.x, destination.y);
      });

      expect(game.handSpells[1]).toContainEqual(expect.objectContaining({ name }));
      expect(game.log.some(message => message === `${name} returns to hand.`)).toBe(true);
      expect(ally).toMatchObject({ x: 0, y: 1, damage: 0 });
      expect(enemy).toMatchObject({ x: 1, y: 2, damage: 0 });
    },
  );

  it('teleports the chosen allies from the void to one underground location during a normal Flanking Maneuver cast', async () => {
    const game = setup();
    game.viewRegion = 'void';
    game.board[1][0].site = null;
    const traveler = unit(game, 'Traveler', 0, 1, 1);
    const exposed = unit(game, 'Exposed traveler', 0, 1, 1);
    const bystander = unit(game, 'Bystander', 0, 1, 1);
    Object.assign(traveler, { region: 'void', voidwalk: true, burrowing: true });
    Object.assign(exposed, { region: 'void', voidwalk: true, _srcCard: { id: 'exposed-card', kind: 'Unit', name: exposed.name } });
    Object.assign(bystander, { region: 'void', voidwalk: true });
    const spell = magic('Flanking Maneuver');
    game.handSpells[1].push(spell);
    game.decks[1].atlas.push(atlas('Drawn Site'));

    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') {
        request.resolve(true);
      } else if (request.kind === 'multi') {
        const selected = request.options.filter(option => option.label === traveler.name || option.label === exposed.name);
        expect(selected).toHaveLength(2);
        request.resolve(selected.map(option => option.value));
      } else if (request.kind === 'single') {
        const selected = request.options.find(option => option.label === '(3, 3) · underground' || option.label === 'Draw from Atlas');
        expect(selected).toBeDefined();
        request.resolve(selected?.value);
      }
    }, async () => {
      await beginCastFromHand(game, 1, spell.id);
      await resolvePendingPlayOnCell(game, traveler.x, traveler.y);
    });

    expect(traveler).toMatchObject({ x: 2, y: 2, region: 'underground' });
    expect(bystander).toMatchObject({ x: 0, y: 1, region: 'void' });
    expect(game.board[2][2].units).toContain(traveler);
    expect(game.board[2][2].units).not.toContain(exposed);
    expect(game.cemetery[1].map(card => card.id)).toContain('exposed-card');
    expect(game.handAtlas[1].map(card => card.name)).toEqual(['Drawn Site']);
    expect(game.handSpells[1]).not.toContainEqual(expect.objectContaining({ name: spell.name }));
  });

  it('clears Geyser’s temporary flood and Airborne after repeated casts in the same turn', async () => {
    const game = setup();
    const foe = unit(game, 'Enemy minion', 0, 1, 2);
    game.decks[1].atlas.push(atlas('First site'), atlas('Second site'));
    const site = game.board[foe.y][foe.x].site!;
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error(`Unexpected prompt ${request.kind}`);
      request.resolve(request.options.find(option => option.label === 'Draw from Atlas')?.value);
    }, async () => {
      for (let cast = 0; cast < 2; cast++) {
        await runSpell(game, 1, magic('Geyser'), { kind: 'click', x: foe.x, y: foe.y });
      }
    });
    expect(site.isWater).toBe(true);
    expect(foe.airborne).toBe(true);
    endTurnForTest(game);
    expect(site.isWater).toBe(false);
    expect(foe.airborne).toBeFalsy();
  });

  it('has Joust swap edge-sharing units before they strike each other', async () => {
    const game = setup();
    const ally = unit(game, 'Lancer', 0, 1, 1);
    const enemy = unit(game, 'Rival', 1, 1, 2);
    expect(await runSpell(game, 1, magic('Joust!'), { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(ally).toMatchObject({ x: 1, y: 1, damage: 2 });
    expect(enemy).toMatchObject({ x: 0, y: 1, damage: 2 });
  });

  it.each(['Fire Harpoons!', 'Riptide', 'Flanking Maneuver', 'Mad Dash', 'Geyser'])(
    '%s lets the player take its card from the Atlas',
    async name => {
      const game = setup();
      const caster = unit(game, 'Caster', 0, 1, 1);
      const foe = unit(game, 'Swimming minion', 0, 2, 2);
      game.board[foe.y][foe.x].site!.isWater = true;
      Object.assign(game, { _lastCasterId: caster.id });
      game.decks[1].atlas.push(atlas('Atlas draw'));
      game.decks[1].spellbook.push(magic('Spellbook draw'));
      let offeredAtlas = false;
      const click = name === 'Flanking Maneuver' ? caster : foe;
      const target = name === 'Mad Dash' ? { kind: 'immediate' as const } : { kind: 'click' as const, x: click.x, y: click.y };

      await withModalQueueForTest(request => {
        if (request.kind !== 'single') throw new Error(`Unexpected prompt ${request.kind}`);
        const atlasOption = request.options.find(option => option.label === 'Draw from Atlas');
        if (atlasOption) offeredAtlas = true;
        request.resolve(atlasOption?.value ?? request.options[0].value);
      }, async () => expect(await runSpell(game, 1, magic(name), target)).toBe(true));

      expect(offeredAtlas).toBe(true);
      expect(game.handAtlas[1].map(card => card.name)).toEqual(['Atlas draw']);
      expect(game.decks[1].spellbook.map(card => card.name)).toEqual(['Spellbook draw']);
    },
  );

  it('resolves the Pact at one life and declares the three-card deck split', async () => {
    const game = setup();
    game.avatars[1].life = 1;
    game.decks[1].atlas.push(atlas('First site'), atlas('Second site'));
    game.decks[1].spellbook.push(magic('First spell'), magic('Second spell'));

    await withModalQueueForTest(request => {
      if (request.kind === 'alert') { request.resolve(); return; }
      if (request.kind !== 'single') throw new Error(`Unexpected prompt ${request.kind}`);
      request.resolve(request.options.find(option => option.value === 'life' || option.value === 1)?.value);
    }, async () => expect(await runSpell(game, 1, magic('Pact with the Devil'), { kind: 'immediate' })).toBe(true));

    expect(game.avatars[1]).toMatchObject({ life: 0, deathsDoor: true });
    expect(game.handAtlas[1].map(card => card.name)).toEqual(['First site']);
    expect(game.handSpells[1].map(card => card.name)).toEqual(['First spell', 'Second spell']);
  });

  it('lets the Pact sacrifice its non-minion copy caster and draws before putting it in the cemetery', async () => {
    const game = setup();
    const orb: Artifact = { id: 'orb-copy', kind: 'Artifact', name: "Orb of Ba'al Berith", player: 1, owner: 1,
      x: 0, y: 1, region: 'surface', cost: 3 };
    game.artifacts.push(orb);
    game.board[orb.y][orb.x].artifacts.push(orb);
    game.decks[1].atlas.push(atlas('First site'), atlas('Second site'), atlas('Third site'));
    Object.assign(game, { _lastCasterId: game.avatars[1].id });

    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error(`Unexpected prompt ${request.kind}`);
      expect(game.cemetery[1]).toHaveLength(0);
      request.resolve(request.options.find(option => option.value === 'sacrifice' || option.value === 3)?.value);
    }, async () => expect(await runSpell(game, 1, magic('Pact with the Devil'), { kind: 'immediate', casterId: orb.id })).toBe(true));

    expect(game.avatars[1].life).toBe(20);
    expect(game.artifacts).toHaveLength(0);
    expect(game.cemetery[1].map(card => card.name)).toEqual([orb.name]);
    expect(game.handAtlas[1]).toHaveLength(3);
  });

  it('collects Site, Aura, minion, and animated artifact cards in their owners’ cemeteries after Peasant Revolt', async () => {
    const game = setup();
    const doomedSite = { ...game.board[1][0].site!, name: 'Great Wall', controller: 1 as const, _srcCard: { ...atlas('Great Wall'), rarity: 'unique' }, _ownerPid: 2 };
    game.board[1][0].site = doomedSite;
    const doomedMinion = unit(game, 'Doomed Unique', 0, 1, 2);
    Object.assign(doomedMinion, { _srcCard: { kind: 'Unit', id: 'doomed-card', name: doomedMinion.name, rarity: 'unique' } });
    const warded = unit(game, 'Warded Elite', 0, 1, 1);
    Object.assign(warded, { rarity: 'elite' });
    grantWard(warded);
    const aura = { id: 'crusade', kind: 'Aura' as const, name: 'Crusade', player: 1 as const, cost: 0,
      threshold: {}, element: 'Earth' as const, shape: 'single' as const, anchor: { x: 0, y: 1 } };
    game.auras.push(aura);
    trackAuraSourceCard(game, aura, 1, { kind: 'Aura', name: aura.name, id: 'crusade-card', rarity: 'unique' });
    game.board[1][0].auraIds.push(aura.id);
    const hemogolem = unit(game, 'Hemogolem', 1, 2, 1);
    const core: Artifact = { id: 'hemogolem-card', kind: 'Artifact', name: hemogolem.name, owner: 1, player: 1,
      x: hemogolem.x, y: hemogolem.y, region: hemogolem.region };
    const binding = { artifactId: core.id, tokenId: hemogolem.id };
    Object.assign(core, { _srcCard: { id: core.id, kind: 'ArtifactCard', name: core.name, rarity: 'elite', cost: 4 }, _hemogolemBinding: binding });
    Object.assign(hemogolem, { rarity: 'elite', _hemogolemBinding: binding });
    game.artifacts.push(core);
    game.board[hemogolem.y][hemogolem.x].artifacts.push(core);

    expect(await runSpell(game, 1, magic('Peasant Revolt'), { kind: 'immediate' })).toBe(true);

    expect(game.board[1][0].site).toMatchObject({ name: 'Rubble', rubble: true });
    expect(game.board[1][0].site?.id).not.toBe(doomedSite.id);
    expect(game.board[1][0].units.map(entry => entry.id)).toEqual([warded.id]);
    expect(game.board[1][0].auraIds).toEqual([]);
    expect(game.auras).toEqual([]);
    expect(game.artifacts).toEqual([]);
    expect(game.board[hemogolem.y][hemogolem.x].units).not.toContain(hemogolem);
    expect(game.cemetery[1].map(card => card.id)).toEqual(['hemogolem-card', 'crusade-card']);
    expect(game.cemetery[2].map(card => card.id)).toEqual(['Great Wall', 'doomed-card']);
  });

  it('limits launcher range by reachable same-region steps', () => {
    const game = setup();
    const origin = { x: 0, y: 0, region: 'surface' as const };
    expect(spellLocationWithinSteps(game, origin, 1, 1, 2)).toBe(true);
    expect(spellLocationWithinSteps(game, origin, 2, 2, 2)).toBe(false);
    expect(spellLocationWithinSteps(game, origin, 3, 3, 3)).toBe(false);
    game.board[1][0].site = null;
    game.board[0][1].site = null;
    expect(spellLocationWithinSteps(game, origin, 1, 1, 3)).toBe(false);
  });

  it('only offers Siege Ballista targets that the bearer can reach in two steps', async () => {
    const game = setup();
    const bearer = unit(game, 'Bearer', 0, 1, 1);
    const assistant = unit(game, 'Assistant', 0, 1, 1);
    const close = unit(game, 'Two steps', 1, 2, 2);
    const far = unit(game, 'Four steps', 2, 3, 2);
    const artifact: Artifact = {
      id: 'ballista', name: 'Siege Ballista', kind: 'Artifact', player: 1, owner: 1, carriedBy: bearer.id,
      x: bearer.x, y: bearer.y, region: bearer.region, cost: 3,
    };
    game.artifacts.push(artifact);
    bearer.carrying.push(artifact.id);
    let action: (() => void) | undefined;
    const done = new Promise<void>(resolve => {
      const actions: Parameters<typeof addBearerArtifactActions>[3] = [];
      addBearerArtifactActions(game, bearer, 1, actions, () => resolve());
      action = actions.find(entry => entry.label === 'Siege Ballista')?.onClick;
    });
    expect(action).toBeDefined();
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error(`Unexpected prompt ${request.kind}`);
      expect(request.options.some(option => option.label.includes(far.name))).toBe(false);
      request.resolve(request.options.find(option => option.label.includes(close.name))?.value);
    }, async () => { action?.(); await done; });
    expect(close.damage).toBe(3);
    expect(far.damage).toBe(0);
    expect(bearer.tapped && assistant.tapped).toBe(true);
  });
});
