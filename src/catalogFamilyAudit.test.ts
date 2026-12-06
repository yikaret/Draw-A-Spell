import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  availableMana, buildPlayablePoolRows, forcePlaceSite, handleUnitSummoned, isMinionDisabledHere,
  mapRowToCard, normalizePoolRows, startGameForTest, startGameWithConfig, threshold, unitIsSilenced,
  withCpuResolutionContext, type Card, type Game, type Token,
} from './App';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8'))));
function card(name: string): Card {
  const row = rows.find(entry => entry.name === name);
  if (!row) throw new Error(`Missing catalog card: ${name}`);
  return mapRowToCard(row)!;
}
const avatar = (id: string, name = 'Sorcerer'): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name, code: name === 'Elementalist' ? 'ELEMENTALIST' : 'SORCERER', element: 'Air', power: 1, life: 20 });
function setup(): Game {
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.turn = 1; g.phase = 'Main'; g.turnNumber = 1; (g as any)._cpuPlayerIds = [1, 2];
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) g.board[y][x].site = { id: `s${x}${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  return g;
}
function add(g: Game, name: string, x = 1, y = 1, changes: Partial<Token> = {}): Token {
  const source = card(name) as Extract<Card, { kind: 'Unit' }>;
  const unit: Token = { ...source, id: `unit-${name}`, kind: 'Token', player: 1, x, y, region: 'surface', tapped: false, damage: 0, carrying: [], summonedThisTurn: false, ...changes };
  (unit as any)._srcCard = source; g.board[y][x].units.push(unit); return unit;
}

describe('manually reviewed generic and grouped catalog families', () => {
  it('A Yeti So Shy uses the shared Outerbound disable, not a missing named branch', () => {
    const g = setup(), yeti = add(g, 'A Yeti So Shy', 2, 2); handleUnitSummoned(g, 1, yeti, (yeti as any)._srcCard);
    expect(isMinionDisabledHere(g, yeti)).toBe(true); expect(yeti.stealth).toBe(false);
  });
  it('Älvalinne Dryads use parsed generic provision, removed when silenced or disabled', () => {
    const g = setup(), before = availableMana(g, 1), dryads = add(g, 'Älvalinne Dryads');
    expect(dryads.providesGeneric).toBe(1); expect(availableMana(g, 1)).toBe(before + 1);
    (g as any)._tempSilencedUnits = { [dryads.id]: 10 }; expect(availableMana(g, 1)).toBe(before);
    delete (g as any)._tempSilencedUnits; (dryads as any)._slumberingDisabled = true; expect(availableMana(g, 1)).toBe(before);
  });
  it.each(['Arid Desert', 'Remote Desert'])('%s uses the grouped nearby surface-minion Genesis resolver once', name => {
    const g = setup(), victim = add(g, 'Apprentice Wizard', 2, 2, { player: 2, power: 5 });
    const below = add(g, 'Apprentice Wizard', 2, 2, { player: 2, power: 5, id: 'below', region: 'underground' });
    forcePlaceSite(g, 1, 1, 1, card(name) as Extract<Card, { kind: 'Site' }>);
    expect(victim.damage).toBe(1); expect(below.damage).toBe(0);
    expect(g.log.filter(line => line.startsWith(`${name} —`))).toHaveLength(1);
  });
  it.each(['Autumn River', 'Spring River', 'Summer River'])('%s uses the grouped look-next-spell decision without drawing it', name => {
    const g = setup(); (g as any)._cpuPlayerIds = [];
    const first = { id: 'next', kind: 'Spell', name: 'Next spell', element: 'Air', cost: 1, threshold: {} } as Card;
    const second = { ...first, id: 'later' }; g.decks[1].spellbook = [first, second];
    forcePlaceSite(g, 1, 1, 1, card(name) as Extract<Card, { kind: 'Site' }>);
    const look = (g as any)._lookX;
    expect(look.cards).toEqual([first]); expect(look.toTake).toBe(0); expect(g.handSpells[1]).toHaveLength(0);
    expect(g.decks[1].spellbook).toEqual([second]);
  });
  it.each([1, 2] as const)('Elementalist setup grants only its controller the additional four affinities (P%s)', pid => {
    const other = pid === 1 ? 2 : 1;
    const g = startGameWithConfig({ avatars: { 1: { card: avatar('one', pid === 1 ? 'Elementalist' : 'Sorcerer') }, 2: { card: avatar('two', pid === 2 ? 'Elementalist' : 'Sorcerer') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } }, 'human', { skipOpeningDraws: true });
    expect(threshold(g, pid)).toEqual({ Air: 1, Earth: 1, Fire: 1, Water: 1 }); expect(threshold(g, other)).toEqual({});
  });
  it('two Elementalist Avatars each receive exactly one additional affinity of every element', () => {
    const g = startGameWithConfig({ avatars: { 1: { card: avatar('one', 'Elementalist') }, 2: { card: avatar('two', 'Elementalist') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } }, 'human', { skipOpeningDraws: true });
    expect(threshold(g, 1)).toEqual({ Air: 1, Earth: 1, Fire: 1, Water: 1 }); expect(threshold(g, 2)).toEqual(threshold(g, 1));
  });
  it.each(['Lone Tower', 'Dark Tower'])('%s gains its Genesis mana only for the first copy of its own name', name => {
    const g = setup(), tower = card(name) as Extract<Card, { kind: 'Site' }>, before = availableMana(g, 1);
    expect(tower.siteGenesis).toBe('TOWER_SINGLETON'); forcePlaceSite(g, 1, 1, 1, tower); expect(availableMana(g, 1)).toBe(before + 1);
    forcePlaceSite(g, 1, 2, 1, { ...tower, id: 'second-tower' }); expect(availableMana(g, 1)).toBe(before + 1);
  });
  it('Open Mausoleum reaches the paid shared Genesis and preserves its exact mana cost', async () => {
    const g = setup(), before = availableMana(g, 1);
    await withCpuResolutionContext(g, async () => { forcePlaceSite(g, 1, 1, 1, card('Open Mausoleum') as Extract<Card, { kind: 'Site' }>); await Promise.resolve(); });
    // Skeleton template loading is performed by the live catalog loader, which
    // this isolated engine fixture deliberately does not invoke. This test
    // verifies routing/payment; source review also follows spawnSkeletonAt.
    expect(availableMana(g, 1)).toBe(before - 1);
  });
  it('Sister Stefánia silences other nearby minions including her own location, but not herself, Avatars, or other regions', () => {
    const g = setup(), sister = add(g, 'Sister Stefánia', 1, 1), same = add(g, 'Apprentice Wizard', 1, 1), diagonal = add(g, 'Apprentice Wizard', 2, 2, { id: 'diagonal' });
    const below = add(g, 'Apprentice Wizard', 1, 1, { id: 'below', region: 'underground' }), far = add(g, 'Apprentice Wizard', 3, 3, { id: 'far' });
    expect(unitIsSilenced(g, same)).toBe(true); expect(unitIsSilenced(g, diagonal)).toBe(true); expect(unitIsSilenced(g, sister)).toBe(false);
    expect(unitIsSilenced(g, below)).toBe(false); expect(unitIsSilenced(g, far)).toBe(false); expect(unitIsSilenced(g, g.avatars[1])).toBe(false);
  });
  it.each(['Sister Stefánia','Sisters of Silence'])('%s stops projecting silence while explicitly silenced, including at the same location', name => {
    const g=setup(),source=add(g,name,1,1),target=add(g,'Apprentice Wizard',1,1);
    expect(unitIsSilenced(g,target)).toBe(true);
    (g as any)._tempSilencedUnits={[source.id]:g.turnNumber};expect(unitIsSilenced(g,target)).toBe(false);
    g.turnNumber++;expect(unitIsSilenced(g,target)).toBe(true);
    g.artifacts.push({ id:'tabula', kind:'Artifact', name:'Tabula Rasa', owner:1, player:1,
      x:source.x, y:source.y, region:source.region, carriedBy:source.id });
    expect(unitIsSilenced(g,target)).toBe(false);
  });
  it.each(['Sister Stefánia','Sisters of Silence'])('%s stops projecting silence while explicitly disabled without recursive source evaluation', name => {
    const g=setup(),source=add(g,name,1,1),target=add(g,'Apprentice Wizard',2,1);
    (source as any)._timedUnitDisables=[{expiresOnPid:2,appliedTurnNumber:g.turnNumber,source:'Freeze'}];expect(unitIsSilenced(g,target)).toBe(false);
    delete(source as any)._timedUnitDisables;(source as any)._slumberingDisabled=true;expect(unitIsSilenced(g,target)).toBe(false);
    (source as any)._arcticFoxCannotBeDisabled=true;expect(unitIsSilenced(g,target)).toBe(true);
  });
});
