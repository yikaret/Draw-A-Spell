import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  activateRiderAction,
  availableMana,
  applyFloodplainFlood,
  beginCastFromHand,
  buildJudgeScenarioGame,
  buildPlayablePoolRows,
  canSummonHere,
  chooseRandomOutcome,
  endStartDraw,
  endTurnForTest,
  isMinionDisabledHere,
  judgeScenarioSettled,
  mapRowToCard,
  normalizePoolRows,
  placeSite,
  playUnitFromHand,
  resolveMoveAndAttack,
  resolvePendingPlayOnCell,
  resolvePendingRandomDiscards,
  settleTriggeredWork,
  strikeDamagePlus,
  tapAvatarForSite,
  threshold,
  withLiveGameProviderForTest,
  withModalQueueForTest,
  type Card,
  type Game,
  type Token,
} from '../App';
import { JUDGE_SCENARIOS } from './judgeScenarios';
import { judgeSnapshotReplacer, judgeSnapshotReviver, restoreJudgeGameReferences } from './scenarioSnapshots';

const pool = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(
  new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8',
)))).map(mapRowToCard).filter((card): card is Card => card !== null);

function setup(id: string): Game {
  const scenario = JUDGE_SCENARIOS.find(entry => entry.id === id);
  if (!scenario) throw new Error(`Missing Judge Lab scenario: ${id}`);
  return buildJudgeScenarioGame(scenario, pool);
}

describe('Judge Lab scenarios', () => {
  it.each(JUDGE_SCENARIOS)('sets up $title from the catalog without playing cards', scenario => {
    const game = buildJudgeScenarioGame(scenario, pool);
    expect(game.phase).toBe('Main');
    expect(game.turn).toBe(scenario.actingPlayer ?? 1);
    expect(judgeScenarioSettled(game)).toBe(true);
    expect(game.log).toEqual([`Judge Lab — ${scenario.title}. Setup complete; no cards were played.`]);
    expect(game.avatars[1]).toMatchObject({ x: 2, y: 3, name: 'Sorcerer' });
    expect(game.avatars[2]).toMatchObject({ x: 2, y: 0, name: 'Sorcerer' });
    const sites = game.board.flat().flatMap(cell => cell.site ? [cell.site] : []);
    expect(sites).toHaveLength(scenario.sites.length);
    const stagedUnits = new Set(game.board.flat().flatMap(cell => cell.units.map(unit => unit.id)));
    const stagedAutomatons = scenario.artifacts?.filter(entry => entry.startsAnimated).length ?? 0;
    expect(stagedUnits.size).toBe(scenario.units.length + (scenario.tokens?.length ?? 0) + stagedAutomatons + 2);
    expect(game.artifacts.map(art => art.name)).toEqual((scenario.artifacts ?? []).map(art => art.name));
    for (const id of [1, 2] as const) {
      expect([...game.handSpells[id], ...game.handAtlas[id]].map(card => card.name).sort())
        .toEqual(scenario.hand.filter(card => card.pid === id).map(card => card.name).sort());
      expect(game.cemetery[id]).toEqual([]);
    }
  });

  it('gives Witching Hour its normal cost and threshold, without triggering an Apprentice Wizard draw', () => {
    const game = setup('witching-hour-avatar');
    const card = game.handSpells[1][0];
    expect(card).toMatchObject({ kind: 'Spell', name: 'Witching Hour', cost: 3, threshold: { Air: 2 } });
    expect(availableMana(game, 1)).toBeGreaterThanOrEqual(3);
    expect(threshold(game, 1).Air).toBeGreaterThanOrEqual(2);
    expect(game.board[2][2].units).toEqual([expect.objectContaining({ name: 'Apprentice Wizard', summonedThisTurn: false })]);
  });

  it('lets the player legally summon Gargantula both next to and on Talamh Dreig’s tile', () => {
    const game = setup('gargantula-talamh');
    const card = game.handSpells[1][0];
    if (card?.kind !== 'Unit') throw new Error('Expected the Gargantula minion in hand');
    expect(card).toMatchObject({ name: 'Gargantula', cost: 4, threshold: { Earth: 3 } });
    expect(availableMana(game, 1)).toBeGreaterThanOrEqual(card.cost);
    expect(threshold(game, 1).Earth).toBeGreaterThanOrEqual(3);
    expect(canSummonHere(game, 1, 2, 2, 'surface', card)).toBe(true);
    expect(canSummonHere(game, 1, 2, 1, 'surface', card)).toBe(true);
    expect(game.board[1][2].units).toEqual([expect.objectContaining({ name: 'Talamh Dreig', player: 2 })]);
    expect(setup('gargantula-talamh').handSpells[1][0].id).not.toBe(card.id);
  });

  it('stages Gargantula without its Genesis dragging an already present minion', () => {
    const scenario = JUDGE_SCENARIOS.find(entry => entry.id === 'gargantula-talamh')!;
    const game = buildJudgeScenarioGame({
      ...scenario,
      units: [...scenario.units, { name: 'Gargantula', pid: 1, tile: 13 }],
      hand: [],
    }, pool);
    expect(game.board[2][2].units).toEqual([expect.objectContaining({ name: 'Gargantula', tapped: false })]);
    expect(game.board[1][2].units).toEqual([expect.objectContaining({ name: 'Talamh Dreig', tapped: false })]);
    expect(judgeScenarioSettled(game)).toBe(true);
  });

  it('stages both the ineligible Mirror Realm and the legal drawn Stream to compare under Overflow', () => {
    const game = setup('overflow-water-site');
    expect(availableMana(game, 1)).toBeGreaterThanOrEqual(3);
    expect(threshold(game, 1).Water).toBeGreaterThanOrEqual(2);
    expect(game.handSpells[1]).toEqual([expect.objectContaining({ name: 'Overflow' })]);
    expect(game.handAtlas[1]).toEqual([expect.objectContaining({ name: 'Mirror Realm', elements: [] })]);
    expect(game.decks[1].atlas).toEqual([expect.objectContaining({ name: 'Stream', elements: ['Water'] })]);
  });

  it('reproduces the printed 5-power Thin Ice trigger through the actual end-turn handler', () => {
    const game = setup('thin-ice-submerge');
    const units = () => game.board[2][2].units;
    expect(units()).toEqual([
      expect.objectContaining({ name: 'Muck Lampreys', power: 2, region: 'surface', submerge: true }),
      expect.objectContaining({ name: 'Sedge Crabs', power: 3, region: 'surface', submerge: false }),
    ]);
    endTurnForTest(game);
    expect(units()).toEqual([expect.objectContaining({ name: 'Muck Lampreys', region: 'underwater' })]);
    expect(game.cemetery[2]).toEqual([expect.objectContaining({ name: 'Sedge Crabs' })]);
    expect(game.decks[2].atlas).toEqual([expect.objectContaining({ name: 'Stream' })]);
    expect(game.queue.length).toBeGreaterThan(0);
    expect(judgeScenarioSettled(game)).toBe(true);
    Object.assign(game, { _pendingSiteMode: { pid: 2, cardId: 'test-target' } });
    expect(judgeScenarioSettled(game)).toBe(false);
  });

  it('preserves engine collections and shared piece identity in a saved snapshot', () => {
    const game = setup('thin-ice-submerge') as Game & { _testMap: Map<string, Set<string>> };
    game._testMap = new Map([['example', new Set(['effect'])]]);
    const avatar = game.avatars[1];
    const raw = JSON.stringify(game, judgeSnapshotReplacer);
    const loaded = restoreJudgeGameReferences(JSON.parse(raw, judgeSnapshotReviver)) as typeof game;
    expect(loaded.avatars[1]).toBe(loaded.board[avatar.y][avatar.x].units[0]);
    expect(loaded._testMap.get('example')).toEqual(new Set(['effect']));
  });

  it.each(['unchanged', 'refreshed'] as const)('replays Sturmgeist after the Field Laborers choice with a %s board snapshot', async snapshot => {
    const game = setup('sturmgeist-interrupts-magic');
    let live = game;
    const prompts: string[] = [];
    await withLiveGameProviderForTest(() => live, () => withModalQueueForTest(request => {
      prompts.push(request.title);
      if (request.kind === 'confirm') return request.resolve(true);
      if (request.kind !== 'single' || request.title !== 'Kiss of Death') throw new Error(`Unexpected ${request.title}`);
      if (snapshot === 'refreshed') live = structuredClone(game);
      expect(availableMana(live, 1)).toBe(3);
      const target = request.options.find(option => option.label.startsWith('Field Laborers · ') && option.label.includes(' · P2 · '));
      if (!target) throw new Error('Missing Field Laborers target');
      request.resolve(target.value);
    }, () => beginCastFromHand(game, 1, game.handSpells[1][0].id, { fromMountedHand: true })));
    expect(prompts).toEqual(['Confirm Spell Cast', 'Kiss of Death']);
    expect(live.board[1][1].units).toEqual([]);
    expect(live.board[2][2].units.map(unit => unit.name)).toEqual(['Field Laborers', 'Sturmgeist']);
    expect(availableMana(live, 1)).toBe(0);
    expect(live.handSpells[1]).toEqual([]);
    expect(live.cemetery[1].map(card => card.name)).toEqual(['Apprentice Wizard', 'Kiss of Death']);
    expect([...live.log].reverse().join('\n')).toMatch(/spends 3[\s\S]*Sturmgeist steps[\s\S]*Apprentice Wizard is destroyed[\s\S]*Sturmgeist strikes the spellcaster for 3[\s\S]*Kiss of Death resolves without effect/);
    if (snapshot === 'refreshed') expect(game.log).toHaveLength(1);
  });

  it('does not let a pending Sturmgeist replay cast into a replacement scenario', async () => {
    const game = setup('sturmgeist-interrupts-magic');
    const replacement = setup('sturmgeist-interrupts-magic');
    let live = game;
    await withLiveGameProviderForTest(() => live, () => withModalQueueForTest(request => {
      if (request.kind === 'confirm') return request.resolve(true);
      if (request.kind !== 'single') throw new Error(`Unexpected ${request.title}`);
      live = replacement;
      request.resolve(request.options.find(option => option.label.startsWith('Field Laborers · ') && option.label.includes(' · P2 · '))!.value);
    }, () => beginCastFromHand(game, 1, game.handSpells[1][0].id, { fromMountedHand: true })));
    for (const board of [game, replacement]) {
      expect(availableMana(board, 1)).toBe(3);
      expect(board.handSpells[1]).toHaveLength(1);
      expect(board.cemetery[1]).toEqual([]);
      expect(board.log).toHaveLength(1);
    }
  });

  it.each(['cast', 'decline'] as const)('offers P2 the choice to %s Valor after the Laborers defend', async response => {
    const game = setup('valor-sturmgeist-bottomless-pit');
    const sturmgeist = game.board[3][2].units.find(unit => unit.name === 'Sturmgeist')!;
    const laborers = game.board[2][3].units.find(unit => unit.name === 'Field Laborers')!;
    const valor = game.handSpells[2][0];
    const initialPower = strikeDamagePlus(game, laborers);
    expect(game.turn).toBe(1);
    expect(threshold(game, 2).Earth).toBeGreaterThanOrEqual(2);

    let castsOffered = 0;
    const prompts: string[] = [];
    await withLiveGameProviderForTest(game, () => withModalQueueForTest(prompt => {
      prompts.push(prompt.title);
      if (prompt.kind === 'single' && /Choose Attack/.test(prompt.title)) {
        const site = prompt.options.find(option => /Attack Site/.test(option.label));
        if (!site) throw new Error('Missing the attack-site choice');
        return prompt.resolve(site.value);
      }
      if (prompt.kind === 'confirm' && (/Confirm Attack/.test(prompt.title) || prompt.title === 'Defend')) {
        return prompt.resolve(true);
      }
      if (prompt.kind === 'multi' && prompt.title === 'Defend') {
        const defender = prompt.options.find(option => /Field Laborers/.test(option.label));
        if (!defender) throw new Error('Missing Field Laborers in the Defend picker');
        return prompt.resolve([defender.value]);
      }
      if (prompt.kind === 'confirm' && prompt.title === 'Valor') {
        castsOffered++;
        expect(prompt.pid).toBe(2);
        expect(game.board[2][2].units.map(unit => unit.name)).toEqual(['Sturmgeist', 'Field Laborers']);
        expect(laborers.tapped).toBe(true);
        expect(game.handSpells[2]).toContain(valor);
        return prompt.resolve(response === 'cast');
      }
      throw new Error(`Unexpected prompt: ${prompt.title}`);
    }, () => resolveMoveAndAttack(game, 1, sturmgeist.id, { x: 2, y: 2, region: 'surface' })));

    expect(castsOffered).toBe(1);
    expect(prompts.indexOf('Valor')).toBeGreaterThan(prompts.lastIndexOf('Defend'));
    expect(sturmgeist.tapped).toBe(true);
    expect(judgeScenarioSettled(game)).toBe(true);
    if (response === 'cast') {
      expect(game.board[1][2].site?.name).toBe('Bottomless Pit');
      expect(game.board[1][2].units).toEqual([expect.objectContaining({ id: sturmgeist.id, tapped: true, damage: 0 })]);
      expect(game.board[2][2].units).toEqual([expect.objectContaining({ id: laborers.id, tapped: true, damage: 0 })]);
      expect(strikeDamagePlus(game, laborers)).toBe(initialPower + 4);
      expect(game.avatars[2].life).toBe(17);
      expect(game.handSpells[2]).toHaveLength(0);
      expect(game.cemetery[2]).toEqual([expect.objectContaining({ id: valor.id })]);
      const chronologicalLog = [...game.log].reverse().join('\n');
      expect(chronologicalLog).toMatch(/Sturmgeist steps toward the caster of Valor[\s\S]*Sturmgeist strikes the spellcaster for 3[\s\S]*(?:Field Laborers.*Valor|Valor.*Field Laborers)[\s\S]*attack fails/);
      expect(chronologicalLog).not.toMatch(/strike damage to Field Laborers|strike damage to Sturmgeist|\bsieges\b/i);
    } else {
      expect(game.handSpells[2]).toEqual([valor]);
      expect(game.avatars[2].life).toBe(20);
      expect(game.board[1][2].units).toEqual([]);
      expect(game.board[2][2].units.map(unit => unit.name)).toEqual(['Sturmgeist']);
      expect(game.cemetery[2]).toEqual([expect.objectContaining({ name: 'Field Laborers' })]);
      expect(game.log).toContain('Sturmgeist deals 3 strike damage to Field Laborers.');
    }
  });

  it('keeps a disabled site from providing mana or affinity even when it is flooded again', async () => {
    const game = setup('hibernal-legion-floodplain');
    const source = { x: 3, y: 2 };
    const target = { x: 2, y: 2 };
    expect(availableMana(game, 1)).toBe(3);
    expect(threshold(game, 1)).toMatchObject({ Earth: 2, Water: 1 });
    expect(applyFloodplainFlood(game, 1, source, target)).toBe(true);
    expect(threshold(game, 1)).toMatchObject({ Earth: 2, Water: 2 });
    endTurnForTest(game);
    await vi.waitFor(() => expect(game.turn).toBe(2));
    endStartDraw(game, 2, 'atlas');
    endTurnForTest(game);
    expect(game.turn).toBe(1);
    endStartDraw(game, 1, 'atlas');
    expect(applyFloodplainFlood(game, 1, source, target)).toBe(true);
    expect(availableMana(game, 1)).toBe(2);
    expect(threshold(game, 1)).toMatchObject({ Earth: 1, Water: 1 });
  });

  it('places the staged Poisoned Well normally without harming the Key’s bearer', async () => {
    const game = setup('key-to-the-city-poisoned-well');
    tapAvatarForSite(game, 1);
    await placeSite(game, 1, 2, 1);
    expect(game.board[1][2].site?.name).toBe('Poisoned Well');
    expect(game.avatars[2].life).toBe(20);
  });

  it('replays Bodach disabling and releasing the Core, then Betrayal transferring its resources', async () => {
    const game = setup('amethyst-core-bodach-betrayal');
    const bodach = game.board[1][2].units.find(unit => unit.name === 'Bodach Bogeyman')!;
    const core = game.board[2][2].units.find(unit => unit.name === 'Amethyst Core Automaton')!;
    const artifact = game.artifacts[0];
    expect(core).toMatchObject({ player: 1, power: 2, x: 2, y: 2 });
    expect(artifact).toMatchObject({ owner: 1, carriedBy: null });
    // Only the acting player has spendable mana. Check the other seat's
    // source total on a separate snapshot; never alter the real replay turn.
    const resources = () => ([1, 2] as const).map(pid => [
      availableMana({ ...structuredClone(game), turn: pid }, pid), threshold(game, pid).Air ?? 0,
    ]);
    expect(resources()).toEqual([[4, 1], [5, 0]]);
    expect(threshold(game, 2).Fire).toBe(3);

    await withLiveGameProviderForTest(game, () => withModalQueueForTest(prompt => {
      if (prompt.kind === 'multi' && prompt.title === 'Bodach Bogeyman') {
        expect(prompt.options).toEqual([expect.objectContaining({ value: core.id })]);
        return prompt.resolve([core.id]);
      }
      if (prompt.kind === 'confirm') return prompt.resolve(true);
      if (prompt.kind === 'single' && prompt.options.length === 1) return prompt.resolve(prompt.options[0].value);
      throw new Error(`Unexpected prompt: ${prompt.title}`);
    }, async () => {
      expect(await activateRiderAction(game, 2, bodach.id, 'pickup')).toBe(true);
      expect(core).toMatchObject({ player: 1, x: 2, y: 1 });
      expect(isMinionDisabledHere(game, core)).toBe(true);
      expect(resources()).toEqual([[3, 0], [5, 0]]);

      expect(await activateRiderAction(game, 2, bodach.id, 'drop')).toBe(true);
      expect(isMinionDisabledHere(game, core)).toBe(false);
      expect(resources()).toEqual([[4, 1], [5, 0]]);

      await beginCastFromHand(game, 2, game.handSpells[2][0].id);
      await resolvePendingPlayOnCell(game, 2, 1);
      expect(core.player).toBe(2);
      expect(game.artifacts).toEqual([artifact]);
      expect(game.cemetery[2].map(card => card.name)).toEqual(['Betrayal']);
      expect(resources()).toEqual([[3, 0], [1, 1]]);
      expect(judgeScenarioSettled(game)).toBe(true);
      endTurnForTest(game);
      endStartDraw(game, 1, 'atlas');
      expect(core.player).toBe(1);
      expect(resources()).toEqual([[4, 1], [5, 0]]);
      expect(availableMana(game, 1)).toBe(4);
      expect(game.phase).toBe('Main');
    }));
  });

  it.each([false, true])('replays Red Desert against the animated Key with release before Genesis = %s', async release => {
    const game = setup('key-to-the-city-bodach');
    const key = game.board[2][2].units.find((unit): unit is Token => unit.kind === 'Token' && unit.name === 'Key to the City Automaton')!;
    const bodach = game.board[1][2].units.find((unit): unit is Token => unit.kind === 'Token' && unit.name === 'Bodach Bogeyman')!;
    expect(key).toMatchObject({ player: 1, power: 2, x: 2, y: 2 });
    expect(availableMana(game, 2)).toBe(3);

    await withLiveGameProviderForTest(game, () => withModalQueueForTest(prompt => {
      if (prompt.kind === 'multi' && prompt.title === 'Bodach Bogeyman') {
        expect(prompt.options).toEqual([expect.objectContaining({ value: key.id })]);
        return prompt.resolve([key.id]);
      }
      if (prompt.kind === 'single' && prompt.title === 'Red Desert') {
        const target = prompt.options.find(option => option.label === 'Valley @ Tile 8');
        if (!target) throw new Error('Missing Valley on tile 8 in the Red Desert picker');
        return prompt.resolve(target.value);
      }
      throw new Error(`Unexpected prompt: ${prompt.title}`);
    }, async () => {
      expect(await activateRiderAction(game, 2, bodach.id, 'pickup')).toBe(true);
      expect(key).toMatchObject({ player: 1, x: 2, y: 1 });
      expect(isMinionDisabledHere(game, key)).toBe(true);
      expect(availableMana(game, 2)).toBe(3);
      if (release) {
        expect(await activateRiderAction(game, 2, bodach.id, 'drop')).toBe(true);
        expect(isMinionDisabledHere(game, key)).toBe(false);
      }

      tapAvatarForSite(game, 2);
      await settleTriggeredWork(game, () => placeSite(game, 2, 3, 1));
      expect(game.board[1][3].site?.name).toBe('Red Desert');
      expect(availableMana(game, 2)).toBe(4);
      expect(key.damage ?? 0).toBe(release ? 0 : 1);
      expect(bodach.damage).toBe(1);
      expect(game.log).toContainEqual(expect.stringContaining(`Red Desert — ${release ? 1 : 2} minion(s) take 1`));
      expect(judgeScenarioSettled(game)).toBe(true);
      endTurnForTest(game);
      await vi.waitFor(() => expect(game.turn).toBe(1));
      endStartDraw(game, 1, 'atlas');
      expect(game.phase).toBe('Main');
      expect(availableMana(game, 1)).toBe(release ? 4 : 3);
    }));
  });

  it.each(['shrine', 'site'] as const)('lets Free City defend against the Harpies attacking the %s', async target => {
    const game = setup('free-city-defends-airborne');
    const shrine = game.board[1][1].units.find(unit => unit.name === 'Shrine of the Dragonlord Automaton');
    const harpies = game.board[1][0].units.find(unit => unit.name === 'Clamor of Harpies');
    const city = game.board[1][1].site;
    if (!shrine || shrine.kind !== 'Token' || !harpies || !city) throw new Error('Missing staged Free City combatants');
    expect(harpies).toMatchObject({ airborne: true });
    let citiesOffered = 0;
    await withLiveGameProviderForTest(game, () => withModalQueueForTest(prompt => {
      if (prompt.kind === 'confirm' && prompt.title === 'Clamor of Harpies — Confirm Attack') return prompt.resolve(true);
      if (prompt.kind === 'confirm' && prompt.title === 'Defend') return prompt.resolve(true);
      if (prompt.kind === 'confirm' && prompt.title === 'Defender Option') {
        expect(target).toBe('shrine');
        return prompt.resolve(false); // Withdraw the Shrine.
      }
      if (prompt.kind === 'multi' && prompt.title === 'Defend') {
        const option = prompt.options.find(entry => entry.label.includes('Free City'));
        expect(option).toBeDefined();
        citiesOffered++;
        return prompt.resolve([option!.value]);
      }
      throw new Error(`Unexpected prompt: ${prompt.title}`);
    }, () => resolveMoveAndAttack(game, 2, harpies.id, { x: 1, y: 1, region: 'surface' },
      target === 'shrine' ? { preferredTargetUnitId: shrine.id } : { preferredTargetSiteId: city.id })));

    expect(citiesOffered).toBe(1);
    expect(game.board[1][1].units).toContain(shrine);
    expect(shrine.damage ?? 0).toBe(0);
    expect(game.artifacts.map(artifact => artifact.name)).toContain('Shrine of the Dragonlord');
    expect(game.cemetery[2].map(card => card.name)).toContain('Clamor of Harpies');
    expect(game.avatars[1].life).toBe(17);
    expect(game.board[1][1].site).toBe(city);
    expect(game.log).toContainEqual(expect.stringContaining('Defenders: Free City'));
    expect(game.log.some(entry => entry.includes('sieges Free City'))).toBe(false);
    if (target === 'shrine') expect(game.log).toContainEqual(expect.stringContaining('Shrine of the Dragonlord Automaton withdraws'));
  });

  it('replays Major Explosion from hand on the Giant’s staged footprint', async () => {
    const game = setup('major-explosion-grid');
    const spell = game.handSpells[1][0];
    (game as Game & { _pendingPlay?: object })._pendingPlay = { pid: 1, kind: 'spell', cardId: spell.id };
    await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve(request.options[0].value);
      if (request.kind === 'confirm') request.resolve(true);
    }, () => resolvePendingPlayOnCell(game, 2, 2));
    expect(game.avatars[1].life).toBe(15);
    expect(game.cemetery[2]).toContainEqual(expect.objectContaining({ name: 'Mountain Giant' }));
  });

  it.each([
    ['Men of Leng', 'Kythera Mechanism'], ['Pookas', 'Kythera Mechanism'],
    ['Men of Leng', 'Black Cat'], ['Pookas', 'Black Cat'],
  ] as const)('replays %s with %s without exposing the opponent’s hand', async (source, chooser) => {
    const game = setup('combat-deathrite-random-discard');
    if (chooser === 'Black Cat') {
      // Remove the newer Mechanism from the staged board so only the Cat applies.
      game.artifacts = [];
      game.avatars[1].carrying = [];
    }
    const pending = game as Game & { _pendingPlay?: object };
    const men = game.board[1][2].units.find(unit => unit.name === 'Men of Leng')!;
    const pookas = game.board[2][2].units.find(unit => unit.name === 'Pookas')!;
    const site = game.handAtlas[2][0];
    const spell = game.handSpells[2][0];
    let choices = 0;
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') {
        request.resolve(true);
        return;
      }
      if (request.kind !== 'single') throw new Error(`Unexpected prompt: ${request.title}`);
      if (request.title !== chooser) throw new Error(`Unexpected choice: ${request.title}`);
      choices++;
      expect(request.pid).toBe(1);
      expect(judgeScenarioSettled(game)).toBe(false);
      expect(game.handAtlas[2]).toEqual([site]);
      expect(game.handSpells[2]).toEqual([spell]);
      if (source === 'Pookas') {
        expect(game.cemetery[1].some(card => card.name === 'Pookas')).toBe(false);
      }
      expect(request.options).toHaveLength(2);
      expect(request.options.map(option => option.label).join(' ')).not.toMatch(/Stream|Firebolts/i);
      const hiddenSite = request.options.find(option => /\b(site|atlas)\b/i.test(option.label));
      expect(hiddenSite).toBeDefined();
      request.resolve(hiddenSite!.value);
    }, async () => {
      if (source === 'Men of Leng') {
        const avatar = game.avatars[2];
        await resolveMoveAndAttack(game, 1, men.id, { x: avatar.x, y: avatar.y, region: avatar.region }, {
          preferredTargetUnitId: avatar.id,
        });
        expect(avatar.life).toBe(18);
      } else {
        pending._pendingPlay = { pid: 1, kind: 'spell', cardId: game.handSpells[1][0].id };
        await resolvePendingPlayOnCell(game, pookas.x, pookas.y);
        expect(game.board[2][2].units).not.toContain(pookas);
      }
      await resolvePendingRandomDiscards(game);
    });
    expect(choices).toBe(1);
    expect(game.cemetery[2]).toEqual([expect.objectContaining({ id: site.id, name: 'Stream' })]);
    expect(game.handAtlas[2]).toEqual([]);
    expect(game.handSpells[2]).toEqual([spell]);
    if (source === 'Pookas') {
      expect(game.cemetery[1]).toContainEqual(expect.objectContaining({ name: 'Pookas' }));
    }
    expect(judgeScenarioSettled(game)).toBe(true);
  });
});

describe('Rules Lab prescribed actions', () => {
  async function summonStagedMinion(game: Game, x: number, y: number) {
    const card = game.handSpells[1][0];
    if (card?.kind !== 'Unit') throw new Error('Expected a minion in the preset hand');
    // The hand button primes a normal unit placement before the tile is clicked.
    Object.assign(game, { _pendingUnitMode: { pid: 1, cardId: card.id, region: 'surface', source: 'hand' } });
    await playUnitFromHand(game, 1, x, y, 'surface');
    expect(game.handSpells[1]).not.toContain(card);
  }

  it('casts Witching Hour with the preset’s eligible allies, but does not affect other units', async () => {
    const game = setup('witching-hour-avatar');
    const spell = game.handSpells[1][0];
    await withModalQueueForTest(prompt => {
      if (prompt.kind === 'confirm') prompt.resolve(true);
      else if (prompt.kind === 'single') prompt.resolve(prompt.options[0].value);
      else throw new Error(`Unexpected prompt: ${prompt.title}`);
    }, () => beginCastFromHand(game, 1, spell.id));
    expect(game.avatars[1]).toMatchObject({ airborne: true, _tempPowerBonus: 1 });
    expect(game.board[2][2].units[0]).toMatchObject({ airborne: true, _tempPowerBonus: 1 });
    for (const unit of [game.avatars[2], game.board[2][3].units[0], game.board[1][2].units[0]]) {
      expect(unit).not.toHaveProperty('airborne', true);
      expect(unit).not.toHaveProperty('_tempPowerBonus', 1);
    }
    expect(game.log).toContainEqual(expect.stringContaining('Witching Hour lifts 2 allies'));
    expect(game.cemetery[1]).toContainEqual(expect.objectContaining({ id: spell.id }));
  });

  it.each([[2, false], [1, true]] as const)('summons Gargantula at row %s and only cocoons when already sharing Talamh’s tile', async (row, cocooned) => {
    const game = setup('gargantula-talamh');
    const talamh = game.board[1][2].units[0];
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'single' || prompt.title !== 'Gargantula — Genesis') throw new Error(`Unexpected prompt: ${prompt.title}`);
      expect(prompt.options).toContainEqual(expect.objectContaining({ value: talamh.id }));
      prompt.resolve(talamh.id);
    }, () => summonStagedMinion(game, 2, row));
    expect(game.board[row][2].units).toContainEqual(expect.objectContaining({ name: 'Gargantula' }));
    expect(game.board[1][2].units).toContain(talamh);
    expect(isMinionDisabledHere(game, talamh)).toBe(cocooned);
    expect(game.log).toContainEqual(expect.stringContaining(cocooned ? 'Gargantula cocoons Talamh Dreig' : 'resists Gargantula'));
  });

  it.each(['play', 'skip'] as const)('draws Stream with Overflow and allows the player to %s the optional placement', async choice => {
    const game = setup('overflow-water-site');
    const overflow = game.handSpells[1][0];
    const stream = game.decks[1].atlas[0];
    await withModalQueueForTest(prompt => {
      if (prompt.kind === 'confirm') {
        prompt.resolve(true);
      } else if (prompt.kind === 'single' && prompt.title === 'Overflow — Play a Water Site') {
        expect(prompt.options.map(option => option.value)).toEqual([stream.id]);
        prompt.resolve(choice === 'play' ? stream.id : null);
      } else if (prompt.kind === 'single' && prompt.title === 'Overflow — Choose a Tile' && choice === 'play') {
        const tile = prompt.options.find(option => option.label === 'Tile 8');
        expect(tile).toBeDefined();
        prompt.resolve(tile!.value);
      } else throw new Error(`Unexpected prompt: ${prompt.title}`);
    }, () => beginCastFromHand(game, 1, overflow.id));
    expect(game.decks[1].atlas).toHaveLength(0);
    expect(game.handAtlas[1].map(card => card.name)).toEqual(choice === 'play' ? ['Mirror Realm'] : ['Mirror Realm', 'Stream']);
    expect(game.board[1][2].site?.name).toBe(choice === 'play' ? 'Stream' : undefined);
    expect(game.avatars[1].tapped).toBe(false);
    expect(game.cemetery[1]).toContainEqual(expect.objectContaining({ id: overflow.id }));
  });

  it('casts Blaze on Field Laborers, then damages only the two departed tiles on Abstain', async () => {
    const game = setup('blaze-stop');
    const spell = game.handSpells[1][0];
    const [laborers, troll] = game.board[2][2].units;
    const unicorn = game.board[1][2].units[0];
    await withModalQueueForTest(prompt => {
      if (prompt.kind === 'confirm') prompt.resolve(true);
      else if (prompt.kind === 'single') prompt.resolve(prompt.options[0].value);
      else throw new Error(`Unexpected prompt: ${prompt.title}`);
    }, async () => {
      await beginCastFromHand(game, 1, spell.id);
      await resolvePendingPlayOnCell(game, 2, 2);
      expect(laborers).toMatchObject({ movementPlus: 2 });
      expect([troll, unicorn]).toEqual([expect.objectContaining({ damage: 0 }), expect.objectContaining({ damage: 0 })]);
      await resolveMoveAndAttack(game, 1, laborers.id, { x: 2, y: 0, region: 'surface' }, { skipAttack: true });
    });
    expect(game.board[0][2].units).toContain(laborers);
    expect([troll, unicorn]).toEqual([expect.objectContaining({ damage: 2 }), expect.objectContaining({ damage: 2 })]);
    expect(game.avatars[2].life).toBe(20);
    expect(game.log.filter(line => line.includes('trail resolves at the stop'))).toHaveLength(1);
  });

  it('replays both Lightning Bolts against Bruin without recording a death', async () => {
    const game = setup('lady-iseult-bruin');
    const [bruin] = game.board[1][2].units;
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'confirm') throw new Error(`Unexpected prompt: ${prompt.title}`);
      prompt.resolve(true);
    }, async () => {
      for (const card of [...game.handSpells[2]]) {
        await beginCastFromHand(game, 2, card.id);
        await resolvePendingPlayOnCell(game, 2, 1);
      }
    });
    expect(game.board[1][2].units).not.toContain(bruin);
    expect(game.queue).not.toContainEqual(expect.objectContaining({ type: 'UNIT_DIED', unitId: bruin.id }));
    expect(game.handSpells[1]).toEqual([]);
    expect(game.cemetery[1]).toEqual([]);
    expect(game.cemetery[2].map(card => card.name)).toEqual(['Lightning Bolt', 'Lightning Bolt']);
    expect(game.log).toContainEqual(expect.stringMatching(/Bruin.*banished/));
  });

  it('summons King Krakalak to tile 12 and adds the damage from both of the Giant’s locations', async () => {
    const game = setup('king-krakalak-grid');
    const giant = game.board[2][2].units[0];
    await summonStagedMinion(game, 1, 2);
    expect(game.board[2][1].site).toMatchObject({ name: 'Rubble', rubble: true });
    expect(game.board[2][2].units).toContain(giant);
    expect(giant).toMatchObject({ name: 'Mountain Giant', damage: 6 });
  });

  it('offers P1 one actual d20 choice for Salmon, with the newer staged Mechanism taking precedence', async () => {
    const game = setup('kythera-and-black-cat');
    let prompts = 0;
    const outcome = await withModalQueueForTest(prompt => {
      prompts++;
      if (prompt.kind !== 'single') throw new Error(`Unexpected prompt: ${prompt.title}`);
      expect(prompt).toMatchObject({ title: 'Kythera Mechanism', pid: 1, allowCancel: false });
      expect(prompt.options).toHaveLength(20);
      prompt.resolve(prompt.options.find(entry => entry.label === '20')!.value);
    }, () => chooseRandomOutcome(game, 20, {
      context: 'Salmon of Knowledge', controllerPid: 1, labels: Array.from({ length: 20 }, (_, i) => String(i + 1)),
    }));
    expect(prompts).toBe(1);
    expect(outcome).toBe(19);
  });

  it('passes P2’s turn, resolves the staged Juggernaut at tile 8, then lets P1 draw', async () => {
    const game = setup('purge-juggernaut-movement');
    const [victim] = game.board[1][2].units;
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'single' || prompt.title !== 'Purge Juggernaut') throw new Error(`Unexpected prompt: ${prompt.title}`);
      expect(prompt.options.map(option => option.label)).toEqual(expect.arrayContaining(['Tile 8', 'Tile 14']));
      prompt.resolve(prompt.options.find(option => option.label === 'Tile 8')!.value);
    }, async () => {
      endTurnForTest(game);
      await vi.waitFor(() => expect(judgeScenarioSettled(game)).toBe(true));
    });
    expect(game.phase).toBe('Start');
    expect(game.board[1][2].units).toEqual([expect.objectContaining({ name: 'Purge Juggernaut', tapped: true })]);
    expect(game.queue).toContainEqual(expect.objectContaining({ type: 'UNIT_DIED', unitId: victim.id }));
    expect(game.log).toContain('Purge Juggernaut moves to Tile 8.');
    endStartDraw(game, 1, 'atlas');
    expect(game.phase).toBe('Main');
    expect(game.handAtlas[1]).toEqual([expect.objectContaining({ name: 'Stream' })]);
  });
});
