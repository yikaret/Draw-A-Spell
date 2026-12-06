import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  availableMana, beginCastFromHand, buildPlayablePoolRows, damageUnit, destroyArtifact, dropArtifacts, effectiveRanged,
  grantWard, mapRowToCard, normalizePoolRows, refreshUnitArtifactPassives,
  resolvePendingPlayOnCell, shootProjectile, siegeSiteIfUnopposed, startGameForTest, unitCannotBeModified, unitIsSilenced,
  unitAbilityValueNow, wardCount, withModalQueueForTest, type Card, type Game, type Token,
} from './App';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8'))));
function card(name: string): Card {
  const row = rows.find(entry => entry.name === name);
  const result = row && mapRowToCard(row);
  if (!result) throw new Error(`${name} is missing from the catalog`);
  return result;
}

function board(avatar = 'Sorcerer'): Game {
  const avatarCard = (name: string) => card(name) as Extract<Card, { kind: 'Avatar' }>;
  const g = startGameForTest({ avatars: { 1: { card: avatarCard(avatar) }, 2: { card: avatarCard('Sorcerer') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, name: 'Steppe', type: 'Site', controller: y >= 2 ? 1 : 2, elements: ['Earth'], isWater: false };
  }
  return g;
}

const addEnemy = (g: Game, x: number, y: number, region: Token['region'] = 'surface') => {
  const u: Token = { id: `enemy-${region}`, kind: 'Token', name: `Enemy ${region}`, player: 2, x, y, region, element: 'Earth', power: 3, damage: 0, tapped: false, carrying: [] };
  g.board[y][x].units.push(u);
  return u;
};
async function prepare(g: Game): Promise<Card> {
  const tablet = card('Tabula Rasa');
  g.handSpells[1].push(tablet);
  await beginCastFromHand(g, 1, tablet.id);
  return tablet;
}

async function conjureInAvatarHands(g: Game, name: string) {
  const spell = card(name);
  const avatar = g.avatars[1];
  g.handSpells[1].push(spell);
  await beginCastFromHand(g, 1, spell.id);
  await withModalQueueForTest(request => {
    if (request.kind === 'confirm') request.resolve(true);
    else if (request.kind === 'single') request.resolve(0);
    else throw new Error(request.title);
  }, () => resolvePendingPlayOnCell(g, avatar.x, avatar.y));
  const artifact = g.artifacts.find(entry => entry.name === name);
  expect(artifact?.carriedBy).toBe(avatar.id);
  return artifact!;
}

describe('Tabula Rasa: ordinary placement and optional minion destination', () => {
  it('can conjure on an allied site without any minions in the realm', async () => {
    const g = board(), tablet = await prepare(g);
    const mana = availableMana(g, 1);
    await withModalQueueForTest(request => {
      if (request.kind !== 'confirm') throw new Error('Unexpected minion choice');
      request.resolve(true);
    }, () => resolvePendingPlayOnCell(g, 0, 2));
    expect(g.board[2][0].artifacts).toContainEqual(expect.objectContaining({ name: 'Tabula Rasa', carriedBy: null }));
    expect(g.handSpells[1]).not.toContain(tablet);
    expect(availableMana(g, 1)).toBeLessThan(mana);
  });

  it('offers normal conjuring on a legal site even if a minion is there', async () => {
    const g = board();
    const enemy = addEnemy(g, 0, 2);
    await prepare(g);
    await withModalQueueForTest(request => {
      if (request.kind === 'single') {
        expect(request.options.map(o => o.label)).toEqual([`${enemy.name} (P2)`, 'Conjure normally here']);
        request.resolve(-1);
      } else if (request.kind === 'confirm') request.resolve(true);
      else throw new Error('Unexpected modal');
    }, () => resolvePendingPlayOnCell(g, 0, 2));
    expect(g.board[2][0].artifacts).toContainEqual(expect.objectContaining({ name: 'Tabula Rasa', carriedBy: null }));
    expect(unitIsSilenced(g, enemy)).toBe(false);
  });

  it('can conjure directly to an enemy minion in the chosen region but not to an enemy Avatar', async () => {
    const g = board();
    const opposingAvatar = g.avatars[2];
    const tablet = await prepare(g);
    const mana = availableMana(g, 1);
    await resolvePendingPlayOnCell(g, opposingAvatar.x, opposingAvatar.y);
    expect(g.artifacts).toHaveLength(0);
    expect(g.handSpells[1]).toContain(tablet);
    expect(availableMana(g, 1)).toBe(mana);

    addEnemy(g, 0, 1);
    const below = addEnemy(g, 0, 1, 'underground');
    g.viewRegion = 'underground';
    await withModalQueueForTest(request => {
      if (request.kind !== 'confirm') throw new Error('Expected one legal destination in this region');
      request.resolve(true);
    }, () => resolvePendingPlayOnCell(g, 0, 1));
    expect(g.artifacts).toContainEqual(expect.objectContaining({ name: 'Tabula Rasa', carriedBy: below.id, region: 'underground' }));
    expect(unitIsSilenced(g, below)).toBe(true);
  });

  it('can be carried by Realm-Eater without silencing it, prevents Immobile, and cannot be dropped', async () => {
    const g = board('Realm-Eater'), avatar = g.avatars[1];
    await prepare(g);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') request.resolve(true);
      else if (request.kind === 'single') request.resolve(0);
      else throw new Error('Unexpected modal');
    }, () => resolvePendingPlayOnCell(g, avatar.x, avatar.y));
    const tablet = g.artifacts.find(a => a.name === 'Tabula Rasa');
    expect(tablet?.carriedBy).toBe(avatar.id);
    expect(unitIsSilenced(g, avatar)).toBe(false);
    expect(unitCannotBeModified(g, avatar)).toBe(true);
    await dropArtifacts(g, 1, avatar.id);
    expect(tablet?.carriedBy).toBe(avatar.id);

    g.board[avatar.y][avatar.x].site!.controller = 2;
    expect(await siegeSiteIfUnopposed(g, 1, avatar, avatar.x, avatar.y)).toBe(true);
    expect(g.board[avatar.y][avatar.x].site?.rubble).toBe(true);
    expect(avatar).not.toHaveProperty('_realmEaterImmobile', true);
    expect(g.log.some(line => line.includes('without becoming immobile'))).toBe(true);
  });

  it('permanently removes an allied Avatar’s existing Ward until a new Ward is granted after the tablet leaves', async () => {
    const g = board(), avatar = g.avatars[1];
    expect(grantWard(avatar, 1, g)).toBe(1);
    const tablet = await conjureInAvatarHands(g, 'Tabula Rasa');
    expect(unitIsSilenced(g, avatar)).toBe(false);
    expect(wardCount(avatar)).toBe(0);
    expect(grantWard(avatar, 1, g)).toBe(0);
    refreshUnitArtifactPassives(g, avatar);
    expect(wardCount(avatar)).toBe(0);

    expect(destroyArtifact(g, tablet)).toBe(true);
    refreshUnitArtifactPassives(g, avatar);
    expect(wardCount(avatar)).toBe(0);
    expect(grantWard(avatar, 1, g)).toBe(1);
  });

  it('suppresses Movement from Seven-League Boots without preventing an allied Avatar from carrying them', async () => {
    const g = board(), avatar = g.avatars[1];
    const boots = await conjureInAvatarHands(g, 'Seven-League Boots');
    expect(unitAbilityValueNow(g, avatar, 'movementPlus')).toBe(7);
    const tablet = await conjureInAvatarHands(g, 'Tabula Rasa');
    expect(boots.carriedBy).toBe(avatar.id);
    expect(unitAbilityValueNow(g, avatar, 'movementPlus')).toBe(0);
    expect(destroyArtifact(g, tablet)).toBe(true);
    expect(unitAbilityValueNow(g, avatar, 'movementPlus')).toBe(7);
  });

  it('suppresses Truesight Crossbow’s range and Stealth detection while an Avatar bears Tabula', async () => {
    const g = board(), avatar = g.avatars[1];
    const hidden = addEnemy(g, avatar.x + 1, avatar.y);
    hidden.stealth = true;
    const crossbow = await conjureInAvatarHands(g, 'Truesight Crossbow');
    const shoot = () => shootProjectile(g, 1, avatar.id, 'E', { bypassTap: true, damageOverride: 1 });
    expect(effectiveRanged(g, avatar)).toBe(1);
    await shoot();
    expect(hidden.damage).toBe(1);

    const tablet = await conjureInAvatarHands(g, 'Tabula Rasa');
    expect(crossbow.carriedBy).toBe(avatar.id);
    expect(effectiveRanged(g, avatar)).toBe(0);
    await shoot();
    expect(hidden.damage).toBe(1);

    expect(destroyArtifact(g, tablet)).toBe(true);
    expect(effectiveRanged(g, avatar)).toBe(1);
    await shoot();
    expect(hidden.damage).toBe(2);
  });

  it('cannot prevent damage with a stale Ward after an allied Avatar’s tablet stops being silenced', async () => {
    const g = board(), avatar = g.avatars[1];
    const tablet = await conjureInAvatarHands(g, 'Tabula Rasa');
    g.auras.push({ id: 'rain', kind: 'Aura', name: 'Acid Rain', cost: 3, threshold: {}, player: 2,
      shape: 'single', element: 'Water', anchor: { x: avatar.x, y: avatar.y }, effect: { silenceSitesArtifacts: true } });
    expect(unitCannotBeModified(g, avatar)).toBe(false);
    expect(grantWard(avatar, 1, g)).toBe(1);
    g.auras.pop();
    expect(unitCannotBeModified(g, avatar)).toBe(true);

    damageUnit(g, avatar, 1);
    expect(avatar.life).toBe(19);
    expect(wardCount(avatar)).toBe(0);
    expect(tablet.carriedBy).toBe(avatar.id);
  });
});
