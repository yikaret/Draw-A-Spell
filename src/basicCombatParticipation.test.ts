import { describe, expect, it } from 'vitest';
import { disableUnitUntilNextTurn, isMinionDisabledHere, resolveMoveAndAttack, startGameForTest, withModalQueueForTest, type Card, type Game, type Token } from './App';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 4, life: 20,
});
const destination = { x: 2, y: 2, region: 'surface' } as const;

function setup(): Game {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    g.board[y][x].site = {
      id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Air'], isWater: false,
    };
  }
  return g;
}

function add(g: Game, name: string, x: number, y: number, props: Partial<Token> = {}): Token {
  const token: Token = {
    id: name, kind: 'Token', name, element: 'Earth', player: 2, x, y, region: 'surface',
    power: 1, def: 10, tapped: false, carrying: [], damage: 0, ...props,
  };
  g.board[y][x].units.push(token);
  return token;
}

async function attackUnit(g: Game, attackerId: string, target: Token, options: {
  defenders: string[]; keep?: boolean; allocateTo?: string;
}) {
  const prompts: string[] = [];
  let allocations: string[] = [];
  await withModalQueueForTest(req => {
    prompts.push(req.title);
    if (req.kind === 'confirm') {
      if (req.title === 'Defender Option') {
        expect(req.pid).toBe(2);
        expect(req.confirmLabel).toBe('Keep in Fight');
        expect(req.cancelLabel).toBe('Withdraw');
        req.resolve(options.keep === true);
      } else {
        expect(req.title === 'Defend' || req.title.endsWith('Confirm Attack')).toBe(true);
        req.resolve(true);
      }
    } else if (req.kind === 'multi' && req.title === 'Defend') {
      expect(req.pid).toBe(2);
      req.resolve(req.options.filter(option => options.defenders.some(name => option.label.startsWith(`${name} @`))).map(option => option.value));
    } else if (req.kind === 'single' && req.title === 'Allocate Strike') {
      expect(req.pid).toBe(1);
      allocations = req.options.map(option => option.label);
      req.resolve(req.options.find(option => option.label.startsWith(`${options.allocateTo} +4 `))?.value ?? null);
    } else {
      throw new Error(`Unexpected prompt: ${req.title}`);
    }
  }, () => resolveMoveAndAttack(g, 1, attackerId, destination, { preferredTargetUnitId: target.id }));
  return { prompts, allocations };
}

describe('attack and defense participation through Move and Attack', () => {
  it('only offers damage allocation among chosen defenders after the original unit withdraws', async () => {
    const g = setup(), target = add(g, 'Original target', 2, 2), bystander = add(g, 'Bystander', 2, 2);
    const first = add(g, 'First defender', 1, 2), second = add(g, 'Second defender', 2, 1);

    const result = await attackUnit(g, g.avatars[1].id, target, { defenders: [first.name, second.name], allocateTo: second.name });

    expect(result.allocations).toEqual([
      'Second defender +1 (now 1/4)', 'Second defender +4 (all remaining)',
      'First defender +1 (now 1/4)', 'First defender +4 (all remaining)',
    ]);
    expect(target).toMatchObject({ damage: 0, tapped: false });
    expect(bystander).toMatchObject({ damage: 0, tapped: false });
    expect(first).toMatchObject({ x: 2, y: 2, damage: 0, tapped: true });
    expect(second).toMatchObject({ x: 2, y: 2, damage: 4, tapped: true });
    expect(g.avatars[1].life).toBe(18);
  });

  it('includes the original target when its controller keeps it in the fight', async () => {
    const g = setup(), target = add(g, 'Original target', 2, 2), defender = add(g, 'Chosen defender', 1, 2);

    const result = await attackUnit(g, g.avatars[1].id, target, { defenders: [defender.name], keep: true, allocateTo: target.name });

    expect(result.allocations).toContain('Original target +4 (all remaining)');
    expect(target).toMatchObject({ damage: 4, tapped: false });
    expect(defender).toMatchObject({ damage: 0, tapped: true });
    expect(g.avatars[1].life).toBe(18);
  });

  it('counts a defender assigned zero damage as struck', async () => {
    const g = setup(), target = add(g, 'Original target', 2, 2);
    const shade = add(g, 'Phantasmal Shade', 1, 2);

    await attackUnit(g, g.avatars[1].id, target, { defenders: [shade.name], keep: true, allocateTo: target.name });

    expect(target.damage).toBe(4);
    expect(g.board[2][2].units.some(unit => unit.id === shade.id)).toBe(false);
    expect(g.log.some(line => line.includes('Phantasmal Shade is struck and dissipates'))).toBe(true);
  });

  it('allows a zero-power attacker to strike without dealing damage', async () => {
    const g = setup(), target = add(g, 'Phantasmal Shade', 2, 2);
    g.avatars[1].power = 0;

    const result = await attackUnit(g, g.avatars[1].id, target, { defenders: [] });

    expect(result.allocations).toEqual([]);
    expect(g.board[2][2].units.some(unit => unit.id === target.id)).toBe(false);
  });

  it('leaves untapped co-located units out when no eligible defender is chosen', async () => {
    const g = setup(), target = add(g, 'Original target', 2, 2), bystander = add(g, 'Bystander', 2, 2);

    const result = await attackUnit(g, g.avatars[1].id, target, { defenders: [] });

    expect(result.prompts).not.toContain('Defender Option');
    expect(result.allocations).toEqual([]);
    expect(target).toMatchObject({ damage: 4, tapped: false });
    expect(bystander).toMatchObject({ damage: 0, tapped: false });
    expect(g.avatars[1].life).toBe(19);
  });

  it('honors Lord of Fear when a withdrawal would leave only one defender', async () => {
    const g = setup(), target = add(g, 'Original target', 2, 2), defender = add(g, 'Chosen defender', 1, 2);
    const lord = add(g, 'Lord of Fear', 2, 3, { player: 1, power: 4 });

    const result = await attackUnit(g, lord.id, target, { defenders: [defender.name] });

    expect(result.allocations).toEqual([]);
    expect(target).toMatchObject({ damage: 4, tapped: false });
    expect(defender).toMatchObject({ x: 2, y: 2, damage: 0, tapped: true });
    expect(g.log.some(line => line.includes('Lord of Fear — a defender cannot fight alone'))).toBe(true);
  });

  it.each(['disabled Lord', 'original target staying'] as const)(
    'allows a defending reinforcement with %s', async (caseName) => {
      const g = setup(), target = add(g, 'Original target', 2, 2), defender = add(g, 'Chosen defender', 1, 2);
      const lord = add(g, 'Lord of Fear', 0, 1, { player: 1, power: 4 });
      const disabled = caseName === 'disabled Lord';
      if (disabled) {
        expect(disableUnitUntilNextTurn(g, lord, 2, 'Freeze')).toBe(true);
        expect(isMinionDisabledHere(g, lord)).toBe(true);
      }

      const result = await attackUnit(g, g.avatars[1].id, target, {
        defenders: [defender.name], keep: !disabled, allocateTo: defender.name,
      });

      expect(result.prompts).toContain('Defender Option');
      expect(target.damage).toBe(0);
      expect(defender).toMatchObject({ x: 2, y: 2, damage: 4, tapped: true });
      expect(g.avatars[1].life).toBe(disabled ? 19 : 18);
      expect(g.log.some(line => line.includes('Lord of Fear — a defender cannot fight alone'))).toBe(false);
    },
  );

  it('lets a Stealthed minion defend without giving the new defender an original-target reaction', async () => {
    const g = setup(), target = add(g, 'Original target', 2, 2);
    const defender = add(g, "Wills-o'-the-Wisp", 1, 2, { stealth: true });

    const result = await attackUnit(g, g.avatars[1].id, target, { defenders: [defender.name] });

    expect(result.prompts).not.toContain("Wills-o'-the-Wisp");
    expect(target).toMatchObject({ damage: 0, tapped: false });
    expect(defender).toMatchObject({ damage: 4, tapped: true });
  });

  it('limits Chimera’s declared attacks and lets each actual defender protect just one original', async () => {
    const g = setup(), chimera = add(g, 'Karkemish Chimera', 2, 3, { player: 1, power: 6 });
    const primary = add(g, 'Primary target', 2, 2), secondary = add(g, 'Second target', 2, 2);
    const third = add(g, 'Third target', 2, 2), bystander = add(g, 'Bystander', 2, 2);
    const defenders = [add(g, 'First defender', 2, 2), add(g, 'Second defender', 2, 2),
      add(g, 'Third defender', 1, 2), add(g, 'Fourth defender', 2, 1)];
    const withdrawalQuestions: string[] = [];
    let allocationLabels: string[] = [];

    await withModalQueueForTest(req => {
      if (req.kind === 'multi' && req.title === 'Karkemish Chimera') {
        expect(req.pid).toBe(1);
        expect(req.options.some(option => option.value === primary.id)).toBe(false);
        req.resolve([secondary.id, third.id]);
      } else if (req.kind === 'confirm' && req.title === 'Defender Option') {
        withdrawalQuestions.push(String(req.message));
        req.resolve(false);
      } else if (req.kind === 'confirm') {
        req.resolve(true);
      } else if (req.kind === 'multi' && req.title === 'Defend') {
        expect(req.options.some(option => [primary, secondary, third].some(target => option.label.startsWith(`${target.name} @`)))).toBe(false);
        req.resolve(req.options.filter(option => defenders.some(defender => option.label.startsWith(`${defender.name} @`))).map(option => option.value));
      } else if (req.kind === 'single' && req.title === 'Choose Unit to Defend') {
        expect(req.pid).toBe(2);
        expect(req.options.map(option => option.value)).toEqual([primary.id, secondary.id, third.id]);
        req.resolve(primary.id);
      } else if (req.kind === 'single' && req.title === 'Allocate Strike') {
        allocationLabels = req.options.map(option => option.label);
        req.resolve(req.options.find(option => option.label.startsWith(`${secondary.name} +6 `))?.value);
      } else {
        throw new Error(`Unexpected prompt: ${req.title}`);
      }
    }, () => resolveMoveAndAttack(g, 1, chimera.id, destination, { preferredTargetUnitId: primary.id }));

    expect(withdrawalQuestions).toHaveLength(1);
    expect(allocationLabels.filter(label => label.includes('+6'))).toHaveLength(6);
    expect(allocationLabels.some(label => label.startsWith(primary.name) || label.startsWith(bystander.name))).toBe(false);
    expect(primary.damage).toBe(0);
    expect(secondary.damage).toBe(6);
    expect(third.damage).toBe(0);
    expect(bystander.damage).toBe(0);
    expect(defenders.every(defender => defender.tapped)).toBe(true);
    expect(chimera.damage).toBe(6);
  });
});

describe('site attacks and interception through Move and Attack', () => {
  it.each([false, true])('strikes a site only when a defender does not commit (%s)', async defends => {
    const g = setup(), neighbor = add(g, 'Neighbor', 2, 2);
    g.board[2][2].site!.controller = 2;
    await withModalQueueForTest(req => {
      if (req.kind === 'single' && req.title.endsWith('Choose Attack')) {
        req.resolve(req.options.find(option => option.label.includes('Attack Site'))?.value);
      } else if (req.kind === 'confirm') {
        req.resolve(true);
      } else if (req.kind === 'multi' && req.title === 'Defend') {
        req.resolve(defends ? [req.options[0].value] : []);
      } else {
        throw new Error(`Unexpected prompt: ${req.title}`);
      }
    }, () => resolveMoveAndAttack(g, 1, g.avatars[1].id, destination));

    expect(g.avatars[2].life).toBe(defends ? 20 : 16);
    expect(neighbor).toMatchObject({ damage: defends ? 4 : 0, tapped: defends });
  });

  it('combines selected interceptors into one fight with a shared allocation, without site damage', async () => {
    const g = setup(), one = add(g, 'First interceptor', 2, 2), two = add(g, 'Second interceptor', 2, 2);
    g.board[2][2].site!.controller = 2;
    const prompts: string[] = [];
    await withModalQueueForTest(req => {
      prompts.push(req.title);
      if (req.kind === 'multi' && req.title === 'Intercept') {
        expect(req.pid).toBe(2);
        req.resolve(req.options.map(option => option.value));
      } else if (req.kind === 'single' && req.title === 'Allocate Strike') {
        expect(req.pid).toBe(1);
        req.resolve(req.options.find(option => option.label.startsWith('Second interceptor +4 '))?.value);
      } else {
        throw new Error(`Unexpected prompt: ${req.title}`);
      }
    }, () => resolveMoveAndAttack(g, 1, g.avatars[1].id, destination, { skipAttack: true }));

    expect(prompts).toEqual(['Intercept', 'Allocate Strike']);
    expect(one).toMatchObject({ damage: 0, tapped: true });
    expect(two).toMatchObject({ damage: 4, tapped: true });
    expect(g.avatars[1].life).toBe(18);
    expect(g.avatars[2].life).toBe(20);
  });

  it('permits a same-location intercept when the mover declines the attack', async () => {
    const g = setup(), pos = g.avatars[1], interceptor = add(g, 'Interceptor', pos.x, pos.y);
    await withModalQueueForTest(req => {
      if (req.kind !== 'single' || req.title !== 'Intercept') throw new Error(`Unexpected prompt: ${req.title}`);
      req.resolve(req.options[0].value);
    }, () => resolveMoveAndAttack(g, 1, pos.id, { x: pos.x, y: pos.y, region: pos.region }, { skipAttack: true }));

    expect(interceptor).toMatchObject({ damage: 4, tapped: true });
    expect(pos.tapped).toBe(true);
    expect(pos.life).toBe(19);
  });
});
