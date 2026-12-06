import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activateTempleOfMoloch, availableMana, beginCastFromMorganaHand, buildPlayablePoolRows, collectUnitSideHands,
  damageUnit, forcePlaceSite, grantWard, handleUnitSummoned, mapRowToCard, moveUnitTo, neighborsFor, normalizePoolRows,
  placeSite, playUnitFromHand, refreshDeckCardForPlay, settleTriggeredWork, startGameForTest, tapAvatarForSite, threshold, withModalQueueForTest,
  type Card, type Game, type Region, type Site, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8'))));
function card<T extends Card['kind']>(name: string, kind: T): Extract<Card, { kind: T }> {
  const row = rows.find(entry => entry.name === name);
  const result = row && mapRowToCard(row);
  if (!result || result.kind !== kind) throw new Error(`Missing ${kind}: ${name}`);
  return result as Extract<Card, { kind: T }>;
}

function setup(): Game {
  const avatar = card('Sorcerer', 'Avatar');
  return startGameForTest({ avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
}

function setSite(game: Game, x: number, y: number, name: string, changes: Partial<Site> = {}) {
  const site: Site = { id: `${x},${y}-${name}`, name, type: 'Site', controller: 1, elements: [], isWater: false, ...changes };
  game.board[y][x].site = site;
  return site;
}

function add(game: Game, name: string, x: number, y: number, player: 1 | 2 = 1, region: Region = 'surface') {
  const source = card(name, 'Unit');
  const unit: Token = { ...source, id: `${source.id}-unit`, kind: 'Token', player, x, y, region,
    tapped: false, damage: 0, carrying: [], summonedThisTurn: false };
  Object.assign(unit, { _srcCard: source });
  game.board[y][x].units.push(unit);
  return { unit, source };
}

describe('card audit follow-up', () => {
  it('loads corrected thresholds, affinity and Avatar powers and refreshes older deck entries', () => {
    const armageddon = card('Armageddon', 'Spell');
    expect(armageddon.threshold).toEqual({ Air: 2, Earth: 2, Fire: 2, Water: 2 });
    expect(card('Winter Nymph', 'Unit').threshold).toEqual({ Water: 2 });
    expect(card('Temple of Moloch', 'Site').elements).toEqual(['Fire']);
    expect(card('Battlemage', 'Avatar').power).toBe(3);
    expect(card('Templar', 'Avatar').power).toBe(2);
    expect(refreshDeckCardForPlay({ ...armageddon, threshold: {} })).toEqual(armageddon);
  });

  it('stacks Cursed Land, charges the new Site controller, and honors suppression', async () => {
    const g = setup();
    setSite(g, 1, 3, 'Cursed Land', { controller: 2 });
    setSite(g, 2, 2, 'Cursed Land', { controller: 2 });
    g.handAtlas[1].push(card('Postern Gate', 'Site'));
    tapAvatarForSite(g, 1);
    await placeSite(g, 1, g.avatars[1].x, g.avatars[1].y);
    expect(g.avatars[1].life).toBe(20);
    expect(g.avatars[2].life).toBe(16);
    forcePlaceSite(g, 1, 1, 2, card('Cursed Land', 'Site'));
    expect(g.avatars[1].life).toBe(16);
    forcePlaceSite(g, 1, 0, 3, card('Smokestacks of Gnaak', 'Site'));
    expect(g.avatars[1].life).toBe(16);
  });

  it.each(['Accursed Tower', 'Accursed Desert'])('%s breaks Ward at its origin and preserves Ward underground', name => {
    const g = setup();
    const { unit: surface } = add(g, 'Apprentice Wizard', 1, 1);
    const { unit: underground } = add(g, 'Apprentice Wizard', 2, 2, 2, 'underground');
    grantWard(surface);
    grantWard(underground);
    forcePlaceSite(g, 1, 1, 1, card(name, 'Site'));
    expect(surface).not.toHaveProperty('_ward');
    expect(underground).toHaveProperty('_ward', 1);
  });

  it('offers Bog itself and stops movement on the chosen surface Site', async () => {
    const g = setup();
    const { unit } = add(g, 'Apprentice Wizard', 1, 1);
    const offered: string[] = [];
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error(`Unexpected prompt: ${request.kind}`);
      offered.push(...request.options.map(option => option.label));
      request.resolve(request.options[0].value);
    }, async () => { forcePlaceSite(g, 1, 1, 1, card('Bog', 'Site')); await Promise.resolve(); });
    setSite(g, 1, 2, 'Steppe');
    expect(offered).toHaveLength(1);
    expect(neighborsFor(unit, g)).toHaveLength(0);
    const { unit: submerged } = add(g, 'Frog', 1, 1, 1, 'underwater');
    setSite(g, 1, 0, 'Waterway', { elements: ['Water'] });
    expect(neighborsFor(submerged, g)).toContainEqual({ x: 1, y: 0, region: 'underwater' });
    setSite(g, 1, 1, 'Steppe');
    expect(neighborsFor(unit, g)).not.toHaveLength(0);
  });

  it('scorches the original Vast Desert Site when no other Site is available', async () => {
    const g = setup();
    const { unit } = add(g, 'Wild Boars', 1, 1);
    let offered = 0;
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw Error('Expected the Desert site choice');
      expect(request).toMatchObject({title:'Vast Desert',pid:1,allowCancel:false});
      expect(request.options).toHaveLength(1);
      expect(request.options[0].label).toContain('Vast Desert');
      expect(unit.damage).toBe(0);
      offered++;
      request.resolve(request.options[0].value);
    }, () => settleTriggeredWork(g, () => forcePlaceSite(g, 1, 1, 1, card('Vast Desert', 'Site'))));
    expect(offered).toBe(1);
    expect(unit.damage).toBe(1);
  });

  it('Holy Ground skips Void Avatars and Hunter’s Lodge reveals enemies throughout the realm', () => {
    const g = setup();
    const [own, enemy] = [g.avatars[1], g.avatars[2]];
    own.life = 10;
    enemy.life = 10;
    g.board[0][2].units.splice(g.board[0][2].units.indexOf(enemy), 1);
    enemy.y = 1;
    enemy.region = 'void';
    g.board[1][2].units.push(enemy);
    forcePlaceSite(g, 1, 2, 2, card('Holy Ground', 'Site'));
    expect(own.life).toBe(13);
    expect(enemy.life).toBe(10);
    const { unit: distant } = add(g, 'Apprentice Wizard', 4, 3, 2);
    const { unit: below } = add(g, 'Apprentice Wizard', 1, 1, 2, 'underground');
    distant.stealth = below.stealth = true;
    forcePlaceSite(g, 1, 0, 0, card("Hunter's Lodge", 'Site'));
    expect(distant.stealth).toBe(false);
    expect(below.stealth).toBe(false);
  });

  it('Iceberg blocks submerging at its own Site until suppressed', () => {
    const g = setup();
    const ice = setSite(g, 1, 1, 'Iceberg', { elements: ['Water'], isWater: true });
    const { unit } = add(g, 'Frog', 1, 1);
    expect(moveUnitTo(g, unit, 1, 1, 'underwater')).toBe(false);
    Object.assign(ice, { _sinterfeeSilenced: true });
    expect(moveUnitTo(g, unit, 1, 1, 'underwater')).toBe(true);
  });

  it('Silence removes Winter Nymph’s trigger and printed affinity from Blacksmith Family', () => {
    const g = setup();
    const { unit: nymph } = add(g, 'Winter Nymph', 1, 1);
    const { unit: family } = add(g, 'Blacksmith Family', 2, 2);
    expect(threshold(g, 1).Fire).toBe(1);
    Object.assign(g, { _tempSilencedUnits: { [nymph.id]: g.turnNumber, [family.id]: g.turnNumber } });
    const { unit, source } = add(g, 'Apprentice Wizard', 1, 1);
    handleUnitSummoned(g, 1, unit, source);
    expect(unit.tapped).toBe(false);
    expect(threshold(g, 1).Fire).toBeUndefined();
  });

  it('Samael counts derived Evil in the cemetery', () => {
    const g = setup();
    g.cemetery[2].push(card('Daperyll Vampire', 'Unit'));
    const { unit, source } = add(g, 'Archangel Samael', 1, 1);
    handleUnitSummoned(g, 1, unit, source);
    expect(g.avatars[2].life).toBe(19);
  });

  it('Gabriel grants a minion spell to another minion and that minion can cast it', async () => {
    const g = setup();
    setSite(g, 1, 1, 'Steppe', { elements: ['Earth'] });
    setSite(g, 1, 2, 'Steppe');
    const boars = card('Wild Boars', 'Unit');
    g.decks[1].spellbook.push(boars);
    const { unit: gabriel, source } = add(g, 'Archangel Gabriel', 1, 1);
    handleUnitSummoned(g, 1, gabriel, source);
    expect(g.decks[1].spellbook).toEqual([boars]);
    const { unit: chosen } = add(g, 'Blacksmith Family', 1, 1);
    handleUnitSummoned(g, 1, gabriel, source);
    expect(g.handSpells[1]).toHaveLength(0);
    expect(collectUnitSideHands(g, 1).find(entry => entry.unitId === chosen.id)?.cards.map(entry => entry.id)).toEqual([boars.id]);
    Object.assign(g, { _cpuPlayerIds: [1] });
    await beginCastFromMorganaHand(g, 1, chosen, boars.id);
    await playUnitFromHand(g, 1, 1, 2, 'surface');
    expect(g.board[2][1].units.some(unit => unit.name === 'Wild Boars')).toBe(true);
  });

  it('Temple of Moloch sacrifices through Ward once per player turn', async () => {
    const g = setup();
    setSite(g, 1, 1, 'Temple of Moloch', { controller: 2 });
    const { unit } = add(g, 'Apprentice Wizard', 1, 1);
    grantWard(unit);
    const before = availableMana(g, 1);
    expect(await activateTempleOfMoloch(g, 1, 1, 1)).toBe(true);
    expect(g.board[1][1].units).not.toContain(unit);
    expect(g.cemetery[1].some(entry => entry.name === unit.name)).toBe(true);
    expect(availableMana(g, 1)).toBe(before + 2);
    add(g, 'Apprentice Wizard', 1, 1);
    expect(await activateTempleOfMoloch(g, 1, 1, 1)).toBe(false);
  });

  it('Four Fat Frogs creates 0-power Beast tokens that do not enter the cemetery', async () => {
    const g = setup();
    setSite(g, 1, 1, 'Steppe');
    await runSpell(g, 1, card('Four Fat Frogs', 'Spell'), { kind: 'click', x: 1, y: 1 });
    const frogs = [...g.board[1][1].units] as Token[];
    expect(frogs).toHaveLength(4);
    for (const frog of frogs) {
      expect(frog).toMatchObject({ name: 'Frog', power: 0, submerge: true, subTypes: ['Beast'] });
      damageUnit(g, frog, 2);
    }
    expect(g.cemetery[1]).toHaveLength(0);
  });
});
