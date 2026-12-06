import { describe, expect, it, vi } from 'vitest';
import {
  damageUnit,
  fight,
  fightAsAttack,
  resolveMoveAndAttack,
  startGameForTest,
  withLiveGameProviderForTest,
  withModalQueueForTest,
  type Avatar,
  type Card,
  type Game,
  type Token,
} from './App';

const avatar = (id: string, name: string, power = 1): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', code: 'SORCERER', element: 'Earth', name, power, life: 20,
});
const spell = (id: string): Extract<Card, { kind: 'Spell' }> => ({
  id, kind: 'Spell', name: id, element: 'Earth', cost: 2, threshold: {},
});
function setup(name1: string, name2 = 'Sorcerer', power = 1): Game {
  return startGameForTest({
    avatars: { 1: { card: avatar('p1', name1, power) }, 2: { card: avatar('p2', name2, power) } },
    decks: {
      1: { atlas: [], spellbook: [] },
      2: { atlas: [], spellbook: [] },
    },
  });
}
function minion(g: Game, pos: Pick<Avatar, 'x' | 'y' | 'region'>, name: string, pid = 2 as 1 | 2, power = 1): Token {
  const token: Token = {
    x: pos.x, y: pos.y, region: pos.region,
    id: name, kind: 'Token', name, element: 'Earth', player: pid, tapped: false, power, carrying: [],
  };
  g.board[pos.y][pos.x].units.push(token);
  return token;
}
function putSite(g: Game, x: number, y: number, pid = 1 as 1 | 2): void {
  g.board[y][x].site = { id: `site-${x}-${y}`, name: 'Test site', type: 'Site', controller: pid, isWater: false, elements: ['Earth'] };
}

describe('Ironclad armor', () => {
  it('prevents three 1-power counterstrikes independently without changing simultaneity', () => {
    const g = setup('Ironclad');
    const ironclad = g.avatars[1];
    fightAsAttack(g, ironclad, ['A', 'B', 'C'].map(name => minion(g, ironclad, name)), true);
    expect(ironclad.life).toBe(20);
    expect(g.log.filter(line => line === "Ironclad's armor absorbs 1 damage.")).toHaveLength(3);
    expect(g.log.some(line => /counter strike pool/.test(line))).toBe(true);
  });

  it('does not turn fully armored strikes into a Death Blow', () => {
    const g = setup('Ironclad', 'Sorcerer', 0);
    const ironclad = g.avatars[1];
    ironclad.life = 0;
    ironclad.deathsDoor = true;
    fightAsAttack(g, ironclad, ['A', 'B', 'C'].map(name => minion(g, ironclad, name)), true);
    expect(g.winner).toBeNull();
  });

  it('takes only the residual damage from higher-power sources', () => {
    const g = setup('Ironclad', 'Sorcerer', 0);
    const ironclad = g.avatars[1];
    fightAsAttack(g, ironclad, [minion(g, ironclad, 'A'), minion(g, ironclad, 'B', 2, 3)], true);
    expect(ironclad.life).toBe(19);
  });

  it('keeps Ward protection simultaneous against stronger defenders', () => {
    const g = setup('Ironclad', 'Sorcerer', 0);
    const ironclad = g.avatars[1] as Avatar & { _ward?: number };
    ironclad._ward = 1;
    fightAsAttack(g, ironclad, [minion(g, ironclad, 'A', 2, 4), minion(g, ironclad, 'B', 2, 4)], true);
    expect(ironclad.life).toBe(20);
    expect(ironclad._ward ?? 0).toBe(0);
  });

  it('prevents individual Arcane Barrage hits that do not have a melee or ranged strike flag', () => {
    const g = setup('Ironclad');
    for (let shot = 0; shot < 5; shot++) damageUnit(g, g.avatars[1], 1, { sourceElement: 'Arcane' });
    expect(g.avatars[1].life).toBe(20);
  });
});

describe('Battlemage kill credit', () => {
  it('does not draw or ask for a draw after an intercepted move without a declared attack', async () => {
    const g = setup('Battlemage');
    g.decks[1].spellbook.push(spell('Do not draw'));
    const attacker = g.avatars[1];
    await withModalQueueForTest(req => { throw new Error(`Unexpected prompt: ${req.title}`); }, async () => {
      fight(g, attacker, [minion(g, attacker, 'Intercepting minion')], true);
      await new Promise<void>(queueMicrotask);
    });
    expect(g.handSpells[1]).toHaveLength(0);
  });

  it('routes the optional draw to the attacking seat and lets it decline', async () => {
    const g = setup('Battlemage', 'Battlemage');
    g.decks[2].spellbook.push(spell('Do not draw'));
    const attacker = g.avatars[2];
    const choices: Array<number | undefined> = [];
    await withLiveGameProviderForTest(g, () => withModalQueueForTest(req => {
      if (req.kind !== 'confirm') throw new Error(`Unexpected prompt: ${req.title}`);
      expect(req.title).toBe('Battlemage');
      choices.push(req.pid);
      req.resolve(false);
    }, async () => {
      fightAsAttack(g, attacker, [minion(g, attacker, 'Target', 1)], true);
      await vi.waitFor(() => expect(choices).toEqual([2]));
    }));
    expect(g.handSpells[1]).toHaveLength(0);
    expect(g.handSpells[2]).toHaveLength(0);
    expect(g.decks[2].spellbook).toHaveLength(1);
  });

  it('offers one draw for each enemy defeated, including a Flaming Sword splash kill', async () => {
    const g = setup('Battlemage');
    const attacker = g.avatars[1];
    g.decks[1].spellbook.push(spell('First spell'), spell('Second spell'));
    g.artifacts.push({
      id: 'sword', kind: 'Artifact', name: 'Flaming Sword', player: 1, owner: 1,
      x: attacker.x, y: attacker.y, region: attacker.region, carriedBy: attacker.id,
    });
    attacker.carrying.push('sword');
    const primary = minion(g, attacker, 'Attack target');
    minion(g, attacker, 'Untargeted minion');
    const prompts: string[] = [];
    await withLiveGameProviderForTest(g, () => withModalQueueForTest(req => {
      if (req.kind !== 'confirm') throw new Error(`Unexpected prompt: ${req.title}`);
      expect(req.pid).toBe(1);
      expect(req.title).toBe('Battlemage');
      prompts.push(String(req.message));
      req.resolve(true);
    }, async () => {
      fightAsAttack(g, attacker, [primary], true);
      await vi.waitFor(() => expect(g.handSpells[1]).toHaveLength(2));
    }));
    expect(prompts).toHaveLength(2);
    expect(prompts).toContain('Draw a spell for killing Attack target?');
    expect(prompts).toContain('Draw a spell for killing Untargeted minion?');
  });
});

function setupBladedancer() {
  const g = setup('Bladedancer');
  const blade = g.avatars[1];
  putSite(g, blade.x, blade.y);
  const destination = { x: blade.x + 1, y: blade.y, region: blade.region };
  putSite(g, destination.x, destination.y);
  return { g, blade, destination };
}

describe('Bladedancer follow-up', () => {
  it('does not spend the first attack on an interception-only fight', async () => {
    const { g, blade } = setupBladedancer();
    await withModalQueueForTest(req => { throw new Error(`Unexpected prompt: ${req.title}`); }, async () => {
      fight(g, blade, [minion(g, blade, 'Interceptor')], true);
      await new Promise<void>(queueMicrotask);
    });
    expect((blade as Avatar & { _bladedancerAttackTurn?: number })._bladedancerAttackTurn).toBeUndefined();
  });

  it('allows a legal extra step without automatically attacking a lone target', async () => {
    const { g, blade, destination } = setupBladedancer();
    const target = minion(g, destination, 'Lone enemy');
    const prompts: string[] = [];
    await withLiveGameProviderForTest(g, () => withModalQueueForTest(req => {
      prompts.push(req.title);
      if (req.kind === 'confirm') {
        expect(req.title).toBe('Bladedancer');
        req.resolve(true);
      } else if (req.kind === 'single') {
        req.resolve(req.options.find(option => /Do NOT attack/.test(option.label))?.value);
      } else {
        throw new Error(`Unexpected prompt: ${req.title}`);
      }
    }, async () => {
      fightAsAttack(g, blade, [minion(g, blade, 'Initial target')], true);
      await vi.waitFor(() => expect(prompts).toContain('Bladedancer — Choose Attack'));
    }));
    expect(blade.x).toBe(destination.x);
    expect(g.board[destination.y][destination.x].units).toContain(target);
    expect(blade.tapped).toBe(false);
  });

  it('does not allow Awakened Mummies to intercept the granted step', async () => {
    const { g, blade, destination } = setupBladedancer();
    const mummy = minion(g, { ...destination, region: 'underground' }, 'Awakened Mummies') as Token & { _awakenedBurrow?: boolean };
    mummy._awakenedBurrow = true;
    await withLiveGameProviderForTest(g, () => withModalQueueForTest(req => {
      if (req.kind !== 'confirm' || req.title !== 'Bladedancer') throw new Error(`Unexpected prompt: ${req.title}`);
      req.resolve(true);
    }, async () => {
      fightAsAttack(g, blade, [minion(g, blade, 'Initial target')], true);
      await vi.waitFor(() => expect(blade.x).toBe(destination.x));
    }));
    expect(mummy.region).toBe('underground');
    expect(mummy.tapped).toBe(false);
    expect(g.log.some(line => /Mummies rise/.test(line))).toBe(false);
  });

  it('offers normal attack and defender choices after the extra step without another tap', async () => {
    const { g, blade, destination } = setupBladedancer();
    const reinforcement = { ...destination, x: destination.x + 1 };
    putSite(g, reinforcement.x, reinforcement.y);
    minion(g, destination, 'Second target');
    minion(g, reinforcement, 'Reinforcement');
    let defenseOffered = false;
    await withLiveGameProviderForTest(g, () => withModalQueueForTest(req => {
      if (req.kind === 'confirm') {
        req.resolve(true);
      } else if (req.kind === 'single') {
        req.resolve(req.options[0]?.value);
      } else if (req.kind === 'multi') {
        expect(req.title).toBe('Defend');
        expect(req.pid).toBe(2);
        defenseOffered = req.options.some(option => option.label.includes('Reinforcement'));
        req.resolve(null);
      } else {
        throw new Error(`Unexpected prompt: ${req.title}`);
      }
    }, async () => {
      const target = minion(g, blade, 'Initial target');
      await resolveMoveAndAttack(g, 1, blade.id, { x: blade.x, y: blade.y, region: blade.region }, { preferredTargetUnitId: target.id });
    }));
    expect(defenseOffered).toBe(true);
    expect(blade.x).toBe(destination.x);
    expect(blade.tapped).toBe(true);
    expect(g.log.some(line => /Bladedancer attacks Second target/.test(line))).toBe(true);
  });
});
