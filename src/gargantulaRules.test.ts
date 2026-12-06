import { describe, expect, it, vi } from 'vitest';
import { handleUnitSummoned, isMinionDisabledHere, resolveGargantulaGenesis, startGameForTest, type Card, type Game, type Token } from './App';

type MinionCard = Extract<Card, { kind: 'Unit' }>;
type Choose = NonNullable<Parameters<typeof resolveGargantulaGenesis>[2]>;

const gargantula: MinionCard = {
  id: 'spider-card', kind: 'Unit', name: 'Gargantula', element: 'Earth', cost: 4, threshold: { Earth: 3 },
  spellcaster: false, power: 4, text: 'Genesis → May drag an adjacent minion here, disabling it in a cocoon.',
};
const talamh: MinionCard = {
  id: 'dragon-card', kind: 'Unit', name: 'Talamh Dreig', element: 'Earth', cost: 7, threshold: { Earth: 3 },
  spellcaster: false, power: 6, text: "Can't be moved by force.",
};
const prey: MinionCard = { ...talamh, id: 'prey-card', name: 'Prey', text: '', power: 4 };

function game(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
  });
  const state = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  state.phase = 'Main';
  state.turn = 1;
  state.turnNumber = 4;
  for (let y = 0; y < state.height; y++) for (let x = 0; x < state.width; x++) {
    state.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  }
  return state;
}

function add(state: Game, card: MinionCard, pid: 1 | 2, x: number, y: number): Token {
  const token: Token = {
    id: `${card.id}:unit`, kind: 'Token', name: card.name, player: pid, element: card.element,
    x, y, region: 'surface', tapped: false, power: card.power, damage: 0, carrying: [],
  };
  Object.assign(token, { _srcCard: card });
  state.board[y][x].units.push(token);
  return token;
}

function pick(target: Token): Choose {
  return async (_pid, { options }) => options.find(option => option.value === target.id)?.value ?? null;
}

describe('Gargantula only cocoons a minion that actually shares her location', () => {
  it.each([1, 2] as const)('does not drag or disable Talamh Dreig from a different location (controller P%s)', async owner => {
    const state = game();
    const spider = add(state, gargantula, 1, 1, 1);
    const dragon = add(state, talamh, owner, 2, 1);
    expect(await resolveGargantulaGenesis(state, spider.id, pick(dragon))).toBe(false);
    expect(dragon.x).toBe(2);
    expect(dragon.tapped).toBe(false);
    expect(isMinionDisabledHere(state, dragon)).toBe(false);
    expect(state.log).toContain('Talamh Dreig cannot be moved by force.');
  });

  it('can cocoon Talamh already sharing the exact location, without moving or forcibly tapping him', async () => {
    const state = game();
    state.board[1][1].site!.name = 'Gnome Hollows';
    const spider = add(state, gargantula, 1, 1, 1);
    const dragon = add(state, talamh, 2, 1, 1);
    Object.assign(dragon, { _ward: 1, stealth: true });
    expect(await resolveGargantulaGenesis(state, spider.id, pick(dragon))).toBe(true);
    expect(isMinionDisabledHere(state, dragon)).toBe(true);
    expect(dragon).toMatchObject({ x: 1, y: 1, tapped: false, stealth: false });
    expect((dragon as any)._ward ?? 0).toBe(0);
    expect(state.log.some(line => /cannot enter|moves to/.test(line))).toBe(false);
  });

  it('does not bypass a destination that forbids entry', async () => {
    const state = game();
    state.board[1][1].site!.name = 'Gnome Hollows';
    const spider = add(state, gargantula, 1, 1, 1);
    const victim = add(state, prey, 2, 1, 2);
    expect(await resolveGargantulaGenesis(state, spider.id, pick(victim))).toBe(false);
    expect(victim.y).toBe(2);
    expect(isMinionDisabledHere(state, victim)).toBe(false);
  });

  it('allows the drag when Talamh’s printed protection is silenced', async () => {
    const state = game();
    const spider = add(state, gargantula, 1, 1, 1);
    const dragon = add(state, talamh, 2, 2, 1);
    Object.assign(state, { _tempSilencedUnits: { [dragon.id]: state.turnNumber } });
    expect(await resolveGargantulaGenesis(state, spider.id, pick(dragon))).toBe(true);
    expect(dragon.x).toBe(1);
    expect(isMinionDisabledHere(state, dragon)).toBe(true);
  });

  it('lets a player skip the only candidate and rechecks adjacency when the choice comes back', async () => {
    const state = game();
    const spider = add(state, gargantula, 2, 1, 1);
    const victim = add(state, prey, 1, 1, 2);
    const decline = vi.fn();
    expect(await resolveGargantulaGenesis(state, spider.id, async (pid, params) => {
      decline(pid, params);
      return null;
    })).toBe(false);
    expect(decline.mock.calls[0]?.[0]).toBe(2);
    expect(decline.mock.calls[0]?.[1]).toMatchObject({ allowCancel: true, options: [{ value: victim.id }] });
    expect(isMinionDisabledHere(state, victim)).toBe(false);

    const stale: Choose = async (_pid, { options }) => {
      state.board[2][1].units = state.board[2][1].units.filter(unit => unit.id !== victim.id);
      victim.x = 4;
      state.board[2][4].units.push(victim);
      return options[0].value;
    };
    expect(await resolveGargantulaGenesis(state, spider.id, stale)).toBe(false);
    expect(victim.x).toBe(4);
    expect(isMinionDisabledHere(state, victim)).toBe(false);
  });

  it('runs from real Genesis and the CPU drags a legal enemy instead of auto-cocooning itself', () => {
    const state = game();
    Object.assign(state, { _cpuPlayerIds: [1] });
    const spider = add(state, gargantula, 1, 1, 1);
    const dragon = add(state, talamh, 2, 2, 1);
    const victim = add(state, prey, 2, 1, 2);
    handleUnitSummoned(state, 1, spider, gargantula);
    expect(isMinionDisabledHere(state, spider)).toBe(false);
    expect(isMinionDisabledHere(state, dragon)).toBe(false);
    expect(victim).toMatchObject({ x: 1, y: 1, tapped: false });
    expect(isMinionDisabledHere(state, victim)).toBe(true);
  });
});
