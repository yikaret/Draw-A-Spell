import { describe, expect, it } from 'vitest';
import {
  damageUnit, endTurnForTest, fight, forcePlaceSite, resolvePendingDeathBlows, startGameForTest, withLiveGameProviderForTest,
  withModalQueueForTest, withSimultaneousDamage, type Artifact, type Card, type Game, type Site, type Token,
} from './App';

type Seat = 1 | 2;
type Prompt = Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
type SacrificePrompt = Extract<Prompt, { kind: 'single' }>;
const flushPrompts = () => new Promise<void>(resolve => setImmediate(resolve));

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20,
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('avatar-1') }, 2: { card: avatar('avatar-2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turnNumber = 5;
  return game;
}

function altar(game: Game, controller: Seat, x = 0, y = 1): Site {
  const site: Site = {
    id: `altar-${x}-${y}`, type: 'Site', name: 'Altar of Malachai', controller,
    elements: [], isWater: false,
  };
  game.board[y][x].site = site;
  return site;
}

function minion(game: Game, name: string, player: Seat, opts: Partial<Token> = {}): Token {
  const card: Extract<Card, { kind: 'Unit' }> = {
    id: `card-${name}`, kind: 'Unit', name, element: 'Earth', rarity: 'Ordinary',
    cost: 1, power: 2, threshold: {}, spellcaster: undefined,
  };
  const unit: Token & { _srcCard: typeof card } = {
    id: `unit-${name}`, kind: 'Token', name, player, element: 'Earth', x: 0, y: 1,
    region: 'surface', damage: 0, power: 2, carrying: [], tapped: false, _srcCard: card, ...opts,
  };
  game.board[unit.y][unit.x].units.push(unit);
  return unit;
}

function prepareDeathBlow(game: Game, pid: Seat): void {
  game.avatars[pid].life = 0;
  game.avatars[pid].deathsDoor = true;
  game.protectedDD[pid] = false;
}

function inRealm(game: Game, unit: Token): boolean {
  return game.board.some(row => row.some(cell => cell.units.some(occupant => occupant.id === unit.id)));
}

function damageAvatar(game: Game, pid: Seat, amount = 1): void {
  damageUnit(game, game.avatars[pid], amount, { isDamage: true });
}

function withPrompts<T>(game: Game, run: (prompts: Prompt[]) => Promise<T>): Promise<T> {
  const prompts: Prompt[] = [];
  return withLiveGameProviderForTest(game, () => withModalQueueForTest(req => prompts.push(req), () => run(prompts)));
}

function chooseSacrifice(prompts: Prompt[], pid: Seat): SacrificePrompt {
  const prompt = prompts.shift();
  if (prompt?.kind !== 'single') throw new Error('Expected one optional Altar sacrifice prompt');
  expect(prompt.title).toMatch(/Altar of Malachai/);
  expect(prompt.pid).toBe(pid);
  expect(prompt.allowCancel).toBe(true);
  return prompt;
}

function select(prompt: SacrificePrompt, unit: Token): void {
  const option = prompt.options.find(candidate => candidate.label.includes(unit.name));
  expect(option?.disabled).not.toBe(true);
  if (!option) throw new Error(`Expected to be able to sacrifice ${unit.name}`);
  prompt.resolve(option.value);
}

describe('Altar of Malachai optional sacrifice on an actual Death Blow', () => {
  it('does not sacrifice anything when damage first puts the Avatar on Death’s Door, or during its protected turn', async () => {
    const game = setup();
    const av = game.avatars[1];
    const site = altar(game, 1, av.x, av.y);
    const ally = minion(game, 'Altar guard', 1, { x: av.x, y: av.y });
    av.life = 1;
    await withPrompts(game, async prompts => {
      damageAvatar(game, 1);
      await resolvePendingDeathBlows(game);
      expect(av).toMatchObject({ life: 0, deathsDoor: true });
      expect(game.protectedDD[1]).toBe(true);
      expect(inRealm(game, ally)).toBe(true);
      expect(site).not.toHaveProperty('_malachaiUsed', true);
      expect(prompts).toHaveLength(1);
      const notice = prompts.shift();
      expect(notice).toMatchObject({ title: "Death's Door", kind: 'alert' });
      if (notice?.kind === 'alert') notice.resolve();
      damageAvatar(game, 1);
      await resolvePendingDeathBlows(game);
      expect(prompts).toHaveLength(0);
      expect(game.winner).toBeNull();
      expect(inRealm(game, ally)).toBe(true);
    });
  });

  it('lets the endangered player select their warded ally at a distant Altar even after the pending hit is cloned', async () => {
    const original = setup();
    altar(original, 2);
    prepareDeathBlow(original, 2);
    const first = minion(original, 'First offering', 2);
    const warded = minion(original, 'Warded offering', 2);
    Object.assign(warded, { _ward: 1 });
    const aegis: Artifact = {
      id: 'carried-aegis', kind: 'Artifact', name: 'Gilded Aegis', owner: 2, player: 2,
      x: warded.x, y: warded.y, region: 'surface', carriedBy: warded.id,
    };
    warded.carrying.push(aegis.id);
    original.artifacts.push(aegis);
    const enemy = minion(original, 'Enemy visitor', 1);
    const burrowed = minion(original, 'Burrowed ally', 2, { region: 'underground', burrowing: true });
    damageAvatar(original, 2);
    expect(original.winner).toBeNull();
    const game = structuredClone(original);

    await withPrompts(game, async prompts => {
      const pending = resolvePendingDeathBlows(game);
      await flushPrompts();
      const prompt = chooseSacrifice(prompts, 2);
      expect(prompt.options.map(option => option.label).join('\n')).toContain(first.name);
      expect(prompt.options.map(option => option.label).join('\n')).not.toContain(enemy.name);
      expect(prompt.options.map(option => option.label).join('\n')).not.toContain(burrowed.name);
      expect(game.winner).toBeNull();
      expect(inRealm(game, warded)).toBe(true);
      expect(game.cemetery[2]).toHaveLength(0);
      select(prompt, warded);
      await pending;
      expect(prompts).toHaveLength(0);
    });
    expect(game.winner).toBeNull();
    expect(game.avatars[2]).toMatchObject({ life: 0, deathsDoor: true });
    expect(game.protectedDD[2]).toBe(false);
    expect(inRealm(game, warded)).toBe(false);
    expect(inRealm(original, warded)).toBe(true);
    expect(game.cemetery[2].map(card => card.name)).toEqual([warded.name]);
    expect(game.artifacts.find(artifact => artifact.id === aegis.id)).toMatchObject({ carriedBy: null });
    expect([first, enemy, burrowed].every(unit => inRealm(game, unit))).toBe(true);
  });

  it('leaves the only minion untouched on decline and then commits the Death Blow', async () => {
    const game = setup();
    altar(game, 1);
    const ally = minion(game, 'Only offering', 1);
    prepareDeathBlow(game, 1);
    await withPrompts(game, async prompts => {
      damageAvatar(game, 1);
      const pending = resolvePendingDeathBlows(game);
      await flushPrompts();
      const prompt = chooseSacrifice(prompts, 1);
      expect(prompt.options).toHaveLength(1);
      expect(inRealm(game, ally)).toBe(true);
      expect(game.winner).toBeNull();
      const turnBefore = { turn: game.turn, turnNumber: game.turnNumber, phase: game.phase };
      endTurnForTest(game);
      expect(game).toMatchObject(turnBefore);
      prompt.resolve(null);
      await pending;
    });
    expect(inRealm(game, ally)).toBe(true);
    expect(game.cemetery[1]).toHaveLength(0);
    expect(game.winner).toBe(2);
  });

  it.each([false, true])('does not hand off an End phase Death Blow until the player answers (%s)', async accept => {
    const game = setup();
    altar(game, 1);
    const offering = minion(game, 'Wildfire offering', 1);
    const endangered = game.avatars[1];
    const turn = game.turnNumber;
    prepareDeathBlow(game, 1);
    Object.assign(game, {
      _wildfires: [{ id: 'wildfire', pid: 2, x: endangered.x, y: endangered.y }],
    });
    await withPrompts(game, async prompts => {
      endTurnForTest(game);
      const pending = resolvePendingDeathBlows(game);
      await flushPrompts();
      const prompt = chooseSacrifice(prompts, 1);
      expect(game).toMatchObject({ winner: null, turn: 1, turnNumber: turn, phase: 'End' });
      expect(game.queue.some(event => event.type === 'TURN_START' && event.pid === 2)).toBe(false);
      if (accept) select(prompt, offering);
      else prompt.resolve(null);
      await pending;
    });
    expect(game.winner).toBe(accept ? null : 2);
    expect(game.turn).toBe(accept ? 2 : 1);
    expect(game.turnNumber).toBe(turn + (accept ? 1 : 0));
    expect(game.log.filter(line => line.startsWith('Wildfire sears'))).toHaveLength(1);
    expect(inRealm(game, offering)).toBe(!accept);
  });

  it('does not regain the once-per-game sacrifice when the same Altar card is put in play again', async () => {
    const game = setup();
    const printedAltar: Extract<Card, { kind: 'Site' }> = {
      id: 'physical-altar', kind: 'Site', name: 'Altar of Malachai', elements: [],
    };
    forcePlaceSite(game, 1, 0, 1, printedAltar);
    const firstSiteId = game.board[1][0].site?.id;
    const first = minion(game, 'First offering', 1);
    const reserve = minion(game, 'Next offering', 1);
    prepareDeathBlow(game, 1);
    await withPrompts(game, async prompts => {
      damageAvatar(game, 1);
      const pending = resolvePendingDeathBlows(game);
      await flushPrompts();
      select(chooseSacrifice(prompts, 1), first);
      await pending;
      expect(game.winner).toBeNull();
      expect(inRealm(game, first)).toBe(false);
      expect(inRealm(game, reserve)).toBe(true);
      // Replaying a site produces a new realm entity, but the printed card's ID is stable.
      forcePlaceSite(game, 1, 0, 1, structuredClone(printedAltar));
      expect(game.board[1][0].site?.id).not.toBe(firstSiteId);
      damageAvatar(game, 1);
      await resolvePendingDeathBlows(game);
      expect(prompts).toHaveLength(0);
      expect(game.winner).toBe(2);
      expect(inRealm(game, reserve)).toBe(true);
    });
  });

  it.each(['enemy site', 'enemy minion', 'burrowed minion', 'silenced site'] as const)(
    'cannot offer a sacrifice with a prohibited %s', async invalid => {
      const game = setup();
      const site = altar(game, invalid === 'enemy site' ? 2 : 1);
      if (invalid === 'silenced site') Object.assign(site, { _sinterfeeSilenced: true });
      const unit = minion(game, 'Invalid offering', invalid === 'enemy minion' ? 2 : 1,
        invalid === 'burrowed minion' ? { region: 'underground', burrowing: true } : {});
      prepareDeathBlow(game, 1);
      await withPrompts(game, async prompts => {
        damageAvatar(game, 1);
        expect(game.winner).toBe(2);
        await resolvePendingDeathBlows(game);
        expect(prompts).toHaveLength(0);
      });
      expect(inRealm(game, unit)).toBe(true);
    },
  );

  it('checks the live offering again before sacrificing, rather than using a stale selection', async () => {
    const game = setup();
    altar(game, 1);
    const ally = minion(game, 'Moved offering', 1);
    prepareDeathBlow(game, 1);
    await withPrompts(game, async prompts => {
      damageAvatar(game, 1);
      const pending = resolvePendingDeathBlows(game);
      await flushPrompts();
      const prompt = chooseSacrifice(prompts, 1);
      game.board[ally.y][ally.x].units = [];
      ally.x = 1;
      game.board[ally.y][ally.x].units.push(ally);
      select(prompt, ally);
      await pending;
      expect(inRealm(game, ally)).toBe(true);
      expect(game.cemetery[1]).toHaveLength(0);
      expect(game.winner).toBe(2);
    });
  });

  it.each([false, true])('resolves First Strike before deciding whether the normal counterstrike can happen (%s)', async accept => {
    const game = setup();
    altar(game, 2);
    const offering = minion(game, 'First strike offering', 2);
    game.board[2][2].site = {
      id: 'fight-site', type: 'Site', name: 'Valley', controller: 1, elements: ['Earth'], isWater: false,
    };
    for (const pid of [1, 2] as const) {
      const avatar = game.avatars[pid];
      game.board[avatar.y][avatar.x].units = [];
      avatar.x = 2; avatar.y = 2;
      game.board[2][2].units.push(avatar);
      prepareDeathBlow(game, pid);
    }
    Object.assign(game, { _strikeFirstThisTurn: { 1: game.turnNumber } });
    // A premature normal counterstrike would spend the attacker's Ward even
    // if the pending First Strike verdict stopped the game afterward.
    const firstStriker = game.avatars[1] as Game['avatars'][1] & { _ward?: number };
    if (!accept) firstStriker._ward = 1;

    const resolvedGame = await withPrompts(game, async prompts => {
      fight(game, game.avatars[1], [game.avatars[2]], true);
      const pending = resolvePendingDeathBlows(game);
      await flushPrompts();
      const prompt = chooseSacrifice(prompts, 2);
      expect(game.winner).toBeNull();
      expect(inRealm(game, offering)).toBe(true);
      if (!accept) expect(firstStriker._ward).toBe(1);
      // A committed UI snapshot can replace the game while its prompt remains open.
      // The deferred counterstrike must read the units from that snapshot.
      const replacement = structuredClone(game);
      await withLiveGameProviderForTest(replacement, async () => {
        if (accept) select(prompt, offering);
        else prompt.resolve(null);
        await pending;
      });
      expect(prompts).toHaveLength(0);
      return replacement;
    });
    expect(game.winner).toBeNull();
    expect(inRealm(game, offering)).toBe(true);
    expect(resolvedGame.winner).toBe(accept ? 2 : 1);
    expect(inRealm(resolvedGame, offering)).toBe(!accept);
    if (!accept) expect(resolvedGame.avatars[1]).toHaveProperty('_ward', 1);
  });

  it.each([['decline both', 'draw'], ['save player 1', 1], ['save both', null]] as const)(
    'waits for both simultaneous Death Blow decisions (%s)', async (decision, winner) => {
      const game = setup();
      altar(game, 1); altar(game, 2, 1, 1);
      const offerings = { 1: minion(game, 'First player offering', 1), 2: minion(game, 'Second player offering', 2, { x: 1 }) };
      prepareDeathBlow(game, 1); prepareDeathBlow(game, 2);
      const saved = (pid: Seat) => decision === 'save both' || (decision === 'save player 1' && pid === 1);
      await withPrompts(game, async prompts => {
        withSimultaneousDamage(game, () => { damageAvatar(game, 1); damageAvatar(game, 2); });
        const pending = resolvePendingDeathBlows(game);
        const asked = new Set<Seat>();
        for (let index = 0; index < 2; index++) {
          await flushPrompts();
          const pid = prompts[0]?.pid;
          if (pid !== 1 && pid !== 2) throw new Error('Expected prompt for a victim of a simultaneous Death Blow');
          expect(asked.has(pid)).toBe(false);
          asked.add(pid);
          expect(game.winner).toBeNull();
          const prompt = chooseSacrifice(prompts, pid);
          if (saved(pid)) select(prompt, offerings[pid]);
          else prompt.resolve(null);
        }
        await pending;
        expect(prompts).toHaveLength(0);
      });
      expect(game.winner).toBe(winner);
      for (const pid of [1, 2] as const) expect(inRealm(game, offerings[pid])).toBe(!saved(pid));
    },
  );
});
