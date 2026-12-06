import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activateFreeCityAttack, availableMana, buildPlayablePoolRows, endTurnForTest, forcePlaceSite,
  grantWard, legalSitePlacement, mapRowToCard, normalizePoolRows, placeSite, playUnitFromHand, replaceErsatzFromCollection,
  resolveMoveAndAttack, startGameForTest, strikeSiteDirectly, tapAvatarForSite, threshold,
  withModalQueueForTest, type Card, type Game, type Token,
} from './App';

const cardRows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(
  readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8'),
)));

function card<K extends Card['kind']>(name: string, kind: K): Extract<Card, { kind: K }> {
  const row = cardRows.find(entry => entry.name === name);
  const mapped = row && mapRowToCard(row);
  if (!mapped || mapped.kind !== kind) throw new Error(`Missing ${kind} ${name}`);
  return mapped as Extract<Card, { kind: K }>;
}

function setup(avatar = 'Sorcerer'): Game {
  return startGameForTest({
    avatars: { 1: { card: card(avatar, 'Avatar') }, 2: { card: card('Sorcerer', 'Avatar') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
}

function minion(g: Game, pid: 1 | 2, id: string, x: number, y: number, power: number): Token {
  const unit: Token = { id, kind: 'Token', name: id, player: pid, x, y, region: 'surface',
    element: 'Earth', power, tapped: false, damage: 0, carrying: [] };
  g.board[y][x].units.push(unit);
  return unit;
}

describe('Magician deck Site rulings', () => {
  it('builds Babel at one square, copies the Tower without a reward, and destroys both components', async () => {
    const g = setup('Magician');
    await forcePlaceSite(g, 1, 2, 3, card('The Base of Babel', 'Site'));
    g.handAtlas[1].push(card('The Apex of Babel', 'Site'));
    g.decks[1].spellbook.push(card('Steppe', 'Site'));
    tapAvatarForSite(g, 1);
    expect(legalSitePlacement(g, 1, 2, 3)).toBe(true);
    await placeSite(g, 1, 2, 3);
    expect(g.board[3][2].site).toMatchObject({
      name: 'The Tower of Babel', elements: ['Air', 'Earth'], rarities: ['Unique', 'Exceptional'],
    });
    expect(availableMana(g, 1)).toBe(2);
    expect(threshold(g, 1)).toMatchObject({ Air: 1, Earth: 1 });
    expect(g.handAtlas[1].map(card => card.name)).toEqual(['Steppe']);

    const mirror = card('Mirror Realm', 'Site');
    g.handAtlas[1].push(mirror);
    g.avatars[1].tapped = false;
    tapAvatarForSite(g, 1);
    Object.assign((g as any)._pendingSiteMode, { cardId: mirror.id });
    await placeSite(g, 1, 2, 2);
    expect(g.board[2][2].site).toMatchObject({ name: 'The Tower of Babel', rarities: ['Unique', 'Exceptional'] });
    expect(availableMana(g, 1)).toBe(4);
    expect(g.winner).toBeNull();
    expect(g.handAtlas[1].map(card => card.name)).toEqual(['Steppe']);

    const spell = card('Peasant Revolt', 'Spell');
    const { runSpell } = await import('./abilities/spells');
    await runSpell(g, 1, spell, { kind: 'immediate' });
    expect(g.cemetery[1].map(card => card.name).sort()).toEqual(['Mirror Realm', 'The Apex of Babel', 'The Base of Babel']);
  });

  it('copies Rubble as controlled replacement terrain and copies Postern Gate before entry', async () => {
    const g = setup();
    await forcePlaceSite(g, 1, 3, 3, card('Rubble', 'Site'));
    g.handAtlas[1].push(card('Mirror Realm', 'Site'));
    tapAvatarForSite(g, 1);
    await placeSite(g, 1, 2, 3);
    expect(g.board[3][2].site).toMatchObject({ name: 'Rubble', controller: 1 });
    expect(availableMana(g, 1)).toBe(0);
    expect(legalSitePlacement(g, 1, 2, 2, card('Steppe', 'Site'))).toBe(true);
    expect(legalSitePlacement(g, 1, 2, 3, card('Steppe', 'Site'))).toBe(true);

    const gateGame = setup();
    await forcePlaceSite(gateGame, 1, 2, 2, card('Postern Gate', 'Site'));
    gateGame.handAtlas[1].push(card('Mirror Realm', 'Site'));
    tapAvatarForSite(gateGame, 1);
    await placeSite(gateGame, 1, 2, 3);
    expect(gateGame.board[3][2].site).toMatchObject({ name: 'Postern Gate', controller: 2 });
    expect(gateGame.board[3][2].site).toHaveProperty('_ownerPid', 1);
  });

  it('waives Babel’s chosen minion cost and still requires threshold', async () => {
    const g = setup();
    await forcePlaceSite(g, 1, 2, 3, card('The Base of Babel', 'Site'));
    g.handAtlas[1].push(card('The Apex of Babel', 'Site'));
    const eligible = { ...card('Wild Boars', 'Unit'), cost: 12, threshold: { Air: 1 } };
    const ineligible = { ...card('Apprentice Wizard', 'Unit'), threshold: { Water: 3 } };
    g.decks[1].spellbook.push(eligible);
    g.handSpells[1].push(ineligible);
    tapAvatarForSite(g, 1);
    await withModalQueueForTest(request => {
      if (request.kind === 'single') {
        if (request.title === 'The Tower of Babel') expect(request.options.map(option => option.value)).toEqual([eligible.id]);
        request.resolve(request.options[0].value);
      }
      if (request.kind === 'confirm') request.resolve(true);
    }, async () => {
      await placeSite(g, 1, 2, 3);
      await playUnitFromHand(g, 1, 2, 3, 'surface');
    });
    expect(g.board[3][2].units.map(unit => unit.name), g.log.join('\n')).toContain('Wild Boars');
    expect(availableMana(g, 1)).toBe(2);
  });

  it('prevents a warded City of Glass strike and puts it in its owner’s cemetery when it shatters', async () => {
    const g = setup();
    await forcePlaceSite(g, 2, 2, 2, card('City of Glass', 'Site'));
    await forcePlaceSite(g, 2, 2, 1, card('Spire', 'Site'));
    const city = g.board[2][2].site!;
    grantWard(city);
    const attacker = minion(g, 1, 'Attacker', 2, 2, 2);
    await strikeSiteDirectly(g, attacker);
    expect(g.avatars[2].life).toBe(20);
    expect(g.board[2][2].site?.name).toBe('City of Glass');
    expect(city).not.toHaveProperty('_ward');
    await strikeSiteDirectly(g, attacker);
    expect(g.avatars[2].life).toBe(18);
    expect(g.board[2][2].site?.name).toBe('Rubble');
    expect(g.cemetery[2].map(card => card.name)).toContain('City of Glass');
  });

  it('keeps Airborne enemies out of Free City’s initiated attack targets', async () => {
    const g = setup();
    await forcePlaceSite(g, 1, 2, 2, card('Free City', 'Site'));
    const flyer = minion(g, 2, 'Airborne enemy', 2, 2, 4);
    Object.assign(flyer, { airborne: true, _srcCard: card('Clamor of Harpies', 'Unit') });
    await withModalQueueForTest(request => {
      throw new Error(`Free City should not get a choice against a lone flyer: ${request.title}`);
    }, () => activateFreeCityAttack(g, 1, 2, 2));
    expect(flyer.damage).toBe(0);
    expect(g.avatars[1].life).toBe(20);

    const grounded = minion(g, 2, 'Grounded enemy', 2, 2, 4);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm' && request.title === 'Free City — Confirm Attack') return request.resolve(true);
      if (request.kind === 'confirm' && request.title === 'Defend') return request.resolve(false);
      throw new Error(`Unexpected prompt: ${request.title}`);
    }, () => activateFreeCityAttack(g, 1, 2, 2));
    expect(grounded.damage).toBe(3);
    expect(flyer.damage).toBe(0);
    expect(g.avatars[1].life).toBe(16);
  });

  it('uses normal simultaneous strikes when Free City defends or attacks', async () => {
    const g = setup();
    await forcePlaceSite(g, 2, 2, 2, card('Free City', 'Site'));
    const attacker = minion(g, 1, 'Attacker', 2, 2, 2);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') request.resolve(true);
      if (request.kind === 'single') request.resolve(request.options.find(option => option.label.includes('Attack Site'))?.value);
      if (request.kind === 'multi') request.resolve(request.options.map(option => option.value));
    }, () => resolveMoveAndAttack(g, 1, attacker.id, attacker));
    expect(g.avatars[2].life).toBe(18);
    expect(g.board[2][2].units).not.toContain(attacker);
    expect(g.board[2][2].site?.name).toBe('Free City');

    g.turn = 2;
    g.turnNumber++;
    const second = minion(g, 1, 'Second target', 2, 2, 4);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') request.resolve(request.title !== 'Defend');
    }, () => activateFreeCityAttack(g, 2, 2, 2));
    expect(second.damage).toBe(3);
    expect(g.avatars[2].life).toBe(14);
    await activateFreeCityAttack(g, 2, 2, 2);
    expect(second.damage).toBe(3);
    expect(g.board[2][2].units.map(unit => unit.name)).toEqual(['Second target']);
  });

  it('spends the avatar’s Site play on Ersatz Platz and preserves units during replacement', async () => {
    const g = setup('Magician');
    await forcePlaceSite(g, 1, 2, 2, card('Ersatz Platz', 'Site'));
    g.decks[1].collection = [card('Free City', 'Site')];
    const unit = minion(g, 1, 'Resident', 2, 2, 2);
    g.avatars[1].tapped = true;
    expect(await replaceErsatzFromCollection(g, 1, 2, 2)).toBe(false);
    g.avatars[1].tapped = false;
    await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve(request.options[0].value);
    }, () => replaceErsatzFromCollection(g, 1, 2, 2));
    expect(g.avatars[1].tapped).toBe(true);
    expect(g.board[2][2].site?.name).toBe('Free City');
    expect(g.board[2][2].units).toContain(unit);
    expect(g.banished[1].map(card => card.name)).toContain('Ersatz Platz');
  });

  it('enforces Magician’s opening Site and counts a legal Postern Gate play', async () => {
    const g = setup('Magician');
    g.firstTurnSiteLock[1] = true;
    g.handAtlas[1].push(card('Postern Gate', 'Site'));
    endTurnForTest(g);
    expect(g.turn).toBe(1);
    expect(g.phase).toBe('Main');
    tapAvatarForSite(g, 1);
    await placeSite(g, 1, 2, 3);
    expect(g.board[3][2].site?.controller).toBe(2);
    expect(g.firstTurnSiteLock[1]).toBe(false);
  });

  it('suppresses Wizard’s Den’s discard during the first successful attack while silenced', async () => {
    const g = setup();
    const drawn = card('Bless', 'Spell');
    g.decks[2].spellbook.push(drawn);
    await forcePlaceSite(g, 2, 2, 2, card("Wizard's Den", 'Site'));
    const den = g.board[2][2].site!;
    Object.assign(den, { _sinterfeeSilenced: true });
    const attacker = minion(g, 1, 'Raider', 2, 2, 1);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') request.resolve(true);
      if (request.kind === 'single') request.resolve(request.options.find(option => option.label.includes('Attack Site'))?.value);
    }, () => resolveMoveAndAttack(g, 1, attacker.id, attacker));
    expect(g.avatars[2].life).toBe(19);
    expect(g.handSpells[2]).toContain(drawn);
    expect(den).toHaveProperty('_wizardDenWatch.triggered', true);
  });
});
