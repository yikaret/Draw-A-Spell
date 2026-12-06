import { describe, expect, it } from 'vitest';
import {
  activateAvatarSpecialForTest,
  resolveLavamancerRubble,
  startGameForTest,
  withModalQueueForTest,
  type Artifact,
  type Card,
  type Game,
  type Site,
  type Token,
} from './App';

const avatar = (id: string, name: 'Lavamancer' | 'Sorcerer'): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name, element: 'Fire', power: 1, life: 20,
  code: name === 'Lavamancer' ? 'LAVAMANCER' : 'SORCERER',
});
const setup = (height = 4) => {
  const game = startGameForTest({
    avatars: { 1: { card: avatar('lava', 'Lavamancer') }, 2: { card: avatar('other', 'Sorcerer') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  }, { boardSize: { w: 5, h: height } });
  (game as any)._cpuPlayerIds = [1];
  return game;
};
const minionAt = (game: Game, id: string, x: number, y: number, name = id): Token => {
  const unit: Token = {
    id, kind: 'Token', name, element: 'Earth', player: 1, x, y, region: 'surface',
    power: 4, damage: 0, tapped: false, carrying: [],
  };
  game.board[y][x].units.push(unit);
  return unit;
};
const putDomain = (game: Game, elements: Array<'Earth' | 'Fire'>) => {
  const positions = [[0, 1], [1, 1], [0, 2], [1, 2]];
  positions.forEach(([x, y], index) => {
    game.board[y][x].site = {
      id: `source-${index}`, type: 'Site', name: `Source ${index}`, controller: 1,
      elements: [elements[index]], isWater: false,
    };
  });
};
const siteAt = (game: Game, name: string, x: number, y: number, element: 'Earth' | 'Fire' | 'Water'): Site => {
  const site: Site = {
    id: `site-${name}`, type: 'Site', name, controller: 1, elements: [element], isWater: element === 'Water',
  };
  game.board[y][x].site = site;
  return site;
};

async function chooseSplit(
  game: Game,
  choose: (choices: Array<{ label: string; description?: string; value: unknown }>) => unknown,
  review: (message: string) => 'confirm' | 'back' | null = () => 'confirm',
) {
  let options: Array<{ label: string; description?: string; value: unknown }> = [];
  let title: string | undefined;
  (game as any)._cpuPlayerIds = [];
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') return;
    if (request.title === 'Lavamancer — Split Preview') {
      request.resolve(review(String(request.message)));
      return;
    }
    title = request.title;
    options = request.options;
    request.resolve(choose(options));
  }, async () => {
    activateAvatarSpecialForTest(game, 1);
    // The Avatar action returns immediately while its modal resolves.
    await new Promise<void>(resolve => setImmediate(resolve));
  });
  return { options, title };
}

describe('Lavamancer printed affinity and Rubble damage', () => {
  it('uses two Earth and two Fire affinity and spends three mana without tapping', () => {
    const game = setup();
    putDomain(game, ['Earth', 'Fire', 'Earth', 'Fire']);
    activateAvatarSpecialForTest(game, 1);
    expect(game.board.flat().filter(cell => cell.site?.rubble)).toHaveLength(1);
    expect((game as any)._manaTally.spent[1]).toBe(3);
    expect(game.avatars[1].tapped).toBe(false);
  });

  it('cannot substitute four Fire affinity for the required Earth affinity', () => {
    const game = setup();
    putDomain(game, ['Fire', 'Fire', 'Fire', 'Fire']);
    activateAvatarSpecialForTest(game, 1);
    expect(game.board.flat().some(cell => cell.site?.rubble)).toBe(false);
    expect((game as any)._manaTally?.spent[1] ?? 0).toBe(0);
    expect(game.log[0]).toContain('two Earth and two Fire');
  });

  it.each([
    { axis: 'Row', direction: 'eastward', delta: 1 },
    { axis: 'Row', direction: 'westward', delta: -1 },
    { axis: 'Column', direction: 'southward', delta: 1 },
    { axis: 'Column', direction: 'northward', delta: -1 },
  ])('offers both legal directions and executes the selected $axis split $direction', async ({ axis, direction, delta }) => {
    const game = setup(5);
    const square = (i: number): [number, number] => axis === 'Row' ? [i, 1] : [1, i];
    const cell = (i: number) => {
      const [x, y] = square(i);
      return game.board[y][x];
    };
    const left = siteAt(game, 'First', ...square(1), 'Earth');
    const middle = siteAt(game, 'Middle', ...square(2), 'Fire');
    const right = siteAt(game, 'Third', ...square(3), 'Earth');
    siteAt(game, 'Fire source', 4, 4, 'Fire');

    const { options, title } = await chooseSplit(game, choices =>
      choices.find(option => option.description === 'Middle' &&
        option.label.startsWith(axis) && option.label.endsWith(direction))?.value ?? null,
    );
    expect(title).toContain('Lavamancer');
    const middleChoices = options.filter(option => option.description === 'Middle' && option.label.startsWith(axis));
    expect(middleChoices).toHaveLength(2);
    expect(middleChoices.map(option => option.label.split(' ').pop()).sort()).toEqual(
      axis === 'Row' ? ['eastward', 'westward'] : ['northward', 'southward'],
    );
    expect(cell(2).site).toMatchObject({ name: 'Rubble', rubble: true });
    expect(cell(2 + delta).site).toBe(middle);
    expect(cell(2 + 2 * delta).site).toBe(delta === 1 ? right : left);
    expect(cell(2 - delta).site).toBe(delta === 1 ? left : right);
    expect((game as any)._manaTally.spent[1]).toBe(3);
  });

  it('omits a direction that would move Bedrock anywhere in its chain and lets the other side move', async () => {
    const game = setup();
    const first = siteAt(game, 'First', 1, 1, 'Earth');
    const middle = siteAt(game, 'Middle', 2, 1, 'Fire');
    const bedrock = siteAt(game, 'Bedrock', 3, 1, 'Earth');
    bedrock.bedrock = true;
    siteAt(game, 'Fire source', 4, 3, 'Fire');

    const { options } = await chooseSplit(game, choices =>
      choices.find(option => option.description === 'Middle' && option.label.endsWith('westward'))?.value ?? null,
    );
    expect(options.some(option => option.description === 'Bedrock')).toBe(false);
    expect(options.some(option => option.description === 'Middle' && option.label.endsWith('eastward'))).toBe(false);
    expect(game.board[1].map(cell => cell.site?.name)).toEqual(['First', 'Middle', 'Rubble', 'Bedrock', undefined]);
    expect(game.board[1][0].site).toBe(first);
    expect(game.board[1][1].site).toBe(middle);
    expect(game.board[1][3].site).toBe(bedrock);
    expect((game as any)._manaTally.spent[1]).toBe(3);
  });

  it('leaves the whole board and mana unchanged when only Bedrock could be shifted', async () => {
    const game = setup();
    siteAt(game, 'First', 0, 1, 'Fire');
    const bedrock = siteAt(game, 'Bedrock', 1, 1, 'Earth');
    bedrock.bedrock = true;
    siteAt(game, 'Fire source', 2, 3, 'Fire');
    siteAt(game, 'Earth source', 4, 3, 'Earth');
    const before = game.board.map(row => row.map(cell => cell.site?.id));

    const { title } = await chooseSplit(game, () => null);

    expect(title).toBeUndefined();
    expect(game.board.map(row => row.map(cell => cell.site?.id))).toEqual(before);
    expect(game.board[1][1].site).toBe(bedrock);
    expect((game as any)._manaTally?.spent[1] ?? 0).toBe(0);
  });

  it('rechecks the whole chain before moving or paying when a choice becomes blocked', async () => {
    const game = setup();
    siteAt(game, 'First', 1, 1, 'Earth');
    siteAt(game, 'Middle', 2, 1, 'Fire');
    const last = siteAt(game, 'Anchor', 3, 1, 'Earth');
    siteAt(game, 'Fire source', 4, 3, 'Fire');
    const before = game.board.map(row => row.map(cell => cell.site?.id));

    await chooseSplit(game, choices => {
      const selected = choices.find(option => option.description === 'Middle' && option.label.endsWith('eastward'));
      expect(selected).toBeDefined();
      last.bedrock = true;
      return selected?.value;
    });

    expect(game.board.map(row => row.map(cell => cell.site?.id))).toEqual(before);
    expect((game as any)._manaTally?.spent[1] ?? 0).toBe(0);
  });

  it('previews visible minions in their projected locations without leaking Stealth or face-down Traps', async () => {
    const game = setup();
    siteAt(game, 'First', 1, 1, 'Earth');
    const breach = siteAt(game, 'Hidden Trap Name', 2, 1, 'Fire');
    breach.trap = { faceDown: true, cost: 2, draftName: 'Wasteland' };
    siteAt(game, 'Anchor', 3, 1, 'Earth');
    siteAt(game, 'Fire source', 4, 3, 'Fire');
    const moving = minionAt(game, 'moving', 2, 1, 'Visible Minion');
    Object.assign(minionAt(game, 'hidden', 1, 1, 'Hidden Enemy Minion'), { player: 2, stealth: true });
    const before = game.board.map(row => row.map(cell => cell.site?.id));

    let reviews = 0;
    const { options } = await chooseSplit(game, choices =>
      choices.find(option => option.description === 'Wasteland' && option.label.endsWith('eastward'))?.value ?? null,
    message => {
      reviews++;
      expect(message).toContain('Rubble opens at Tile 8');
      expect(message).toContain('Tile 8 → Tile 9 · Wasteland');
      expect(message).toContain('Tile 9 → Tile 10 · Anchor');
      expect(message).toContain('Visible Minion · Tile 9 (surface)');
      expect(message).not.toContain('Hidden Enemy Minion');
      expect(message).not.toContain('Hidden Trap Name');
      expect(moving.x).toBe(2);
      expect(game.board.map(row => row.map(cell => cell.site?.id))).toEqual(before);
      expect((game as any)._manaTally?.spent[1] ?? 0).toBe(0);
      return null;
    });

    expect(reviews).toBe(1);
    expect(options.some(option => option.description === 'Hidden Trap Name')).toBe(false);
    expect(game.board.map(row => row.map(cell => cell.site?.id))).toEqual(before);
    expect((game as any)._manaTally?.spent[1] ?? 0).toBe(0);
  });

  it('can go back to choose another direction without spending mana for the first preview', async () => {
    const game = setup();
    siteAt(game, 'First', 1, 1, 'Earth');
    siteAt(game, 'Middle', 2, 1, 'Fire');
    siteAt(game, 'Anchor', 3, 1, 'Earth');
    siteAt(game, 'Fire source', 4, 3, 'Fire');
    let choicesMade = 0;
    await chooseSplit(game, choices => {
      const direction = choicesMade++ === 0 ? 'eastward' : 'westward';
      return choices.find(option => option.description === 'Middle' && option.label.endsWith(direction))?.value ?? null;
    }, message => {
      expect((game as any)._manaTally?.spent[1] ?? 0).toBe(0);
      if (choicesMade === 1) {
        expect(message).toContain('Tile 8 → Tile 9');
        return 'back';
      }
      expect(message).toContain('Tile 8 → Tile 7');
      return 'confirm';
    });

    expect(choicesMade).toBe(2);
    expect(game.board[1].map(cell => cell.site?.name)).toEqual(['First', 'Middle', 'Rubble', 'Anchor', undefined]);
    expect((game as any)._manaTally.spent[1]).toBe(3);
  });

  it.each([
    { flooded: false, affected: 'underground', excluded: 'underwater' },
    { flooded: true, affected: 'underwater', excluded: 'underground' },
  ] as const)('previews the Rubble subsurface as $affected without listing $excluded minions', async ({ flooded, affected, excluded }) => {
    const game = setup();
    siteAt(game, 'First', 1, 1, 'Earth');
    siteAt(game, 'Middle', 2, 1, 'Fire');
    siteAt(game, 'Anchor', 3, 1, 'Earth');
    siteAt(game, 'Fire source', 4, 3, 'Fire');
    siteAt(game, 'Nearby water', 1, 2, 'Water');
    siteAt(game, 'Nearby land', 2, 2, 'Earth');
    (game as any)._worldFlooded = flooded;
    minionAt(game, 'diver', 1, 2, 'Visible Diver').region = 'underwater';
    minionAt(game, 'digger', 2, 2, 'Visible Digger').region = 'underground';

    await chooseSplit(game, choices =>
      choices.find(option => option.description === 'Middle' && option.label.endsWith('eastward'))?.value ?? null,
    message => {
      expect(message).toContain(`surface and ${affected}`);
      expect(message).toContain(flooded ? 'Visible Diver' : 'Visible Digger');
      expect(message).not.toContain(flooded ? 'Visible Digger' : 'Visible Diver');
      return null;
    });
  });

  it('requires a new preview when a site is replaced while confirmation is open', async () => {
    const game = setup();
    siteAt(game, 'First', 1, 1, 'Earth');
    siteAt(game, 'Middle', 2, 1, 'Fire');
    siteAt(game, 'Anchor', 3, 1, 'Earth');
    siteAt(game, 'Fire source', 4, 3, 'Fire');
    let choicesMade = 0;
    await chooseSplit(game, choices => {
      if (++choicesMade > 1) return null;
      return choices.find(option => option.description === 'Middle' && option.label.endsWith('eastward'))?.value ?? null;
    }, () => {
      siteAt(game, 'Replacement', 3, 1, 'Earth');
      return 'confirm';
    });

    expect(choicesMade).toBe(2);
    expect(game.board[1].map(cell => cell.site?.name)).toEqual([undefined, 'First', 'Middle', 'Replacement', undefined]);
    expect((game as any)._manaTally?.spent[1] ?? 0).toBe(0);
    expect(game.log.some(line => line.includes('board changed during the Lavamancer preview'))).toBe(true);
  });

  it('shifts existing Rubble as part of the contiguous line into a void occupied by a voidwalker', async () => {
    const game = setup();
    siteAt(game, 'First', 1, 1, 'Earth');
    const middle = siteAt(game, 'Middle', 2, 1, 'Fire');
    const rubble = siteAt(game, 'Rubble', 3, 1, 'Earth');
    Object.assign(rubble, { rubble: true, controller: null, elements: [] });
    siteAt(game, 'Fire source', 0, 3, 'Fire');
    siteAt(game, 'Earth source', 4, 3, 'Earth');
    const walker = minionAt(game, 'voidwalker', 4, 1);
    Object.assign(walker, { region: 'void', voidwalk: true });

    const { options } = await chooseSplit(game, choices =>
      choices.find(option => option.description === 'Middle' && option.label.endsWith('eastward'))?.value ?? null,
    );
    expect(options.some(option => option.description === 'Middle' && option.label.endsWith('eastward'))).toBe(true);
    expect(game.board[1][4].site).toBe(rubble);
    expect(game.board[1][3].site).toBe(middle);
    expect(game.board[1][2].site).toMatchObject({ name: 'Rubble', rubble: true });
    expect(game.board[1][2].site).not.toBe(rubble);
    expect(game.board[1][4].units).toEqual([walker]);
    expect(walker).toMatchObject({ x: 4, y: 1, region: 'surface' });
  });

  it('damages minions on the Rubble square and all eight nearby squares, excluding Avatars', () => {
    const game = setup();
    const center = minionAt(game, 'center', 2, 2);
    const north = minionAt(game, 'north', 2, 1);
    const east = minionAt(game, 'east', 3, 2);
    const south = minionAt(game, 'south', 2, 3);
    const west = minionAt(game, 'west', 1, 2);
    const diagonal = minionAt(game, 'diagonal', 1, 1);
    const distant = minionAt(game, 'distant', 0, 0);
    resolveLavamancerRubble(game, 1, 2, 2);
    for (const unit of [center, north, east, south, west, diagonal]) expect(unit.damage).toBe(1);
    expect(distant.damage).toBe(0);
    expect(game.avatars[1].life).toBe(20);
  });

  it('damages nearby surface and underground minions, but not submerged or void minions', () => {
    const game = setup();
    siteAt(game, 'Pond', 2, 1, 'Water');
    siteAt(game, 'Valley', 3, 1, 'Earth');
    const surface = minionAt(game, 'surface', 2, 1);
    const underground = minionAt(game, 'underground', 3, 1);
    Object.assign(underground, { region: 'underground', burrowing: true });
    const submerged = minionAt(game, 'submerged', 2, 1);
    Object.assign(submerged, { region: 'underwater', submerge: true });
    const voidwalker = minionAt(game, 'voidwalker', 3, 2);
    Object.assign(voidwalker, { region: 'void', voidwalk: true });

    resolveLavamancerRubble(game, 1, 2, 2);

    expect(surface.damage).toBe(1);
    expect(underground.damage).toBe(1);
    expect(submerged.damage).toBe(0);
    expect(voidwalker.damage).toBe(0);
  });

  it('uses underwater instead of underground if the Rubble itself is flooded', () => {
    const game = setup();
    (game as any)._worldFlooded = true;
    siteAt(game, 'Pond', 2, 1, 'Water');
    const submerged = minionAt(game, 'submerged', 2, 1);
    Object.assign(submerged, { region: 'underwater', submerge: true });
    const voidwalker = minionAt(game, 'voidwalker', 3, 2);
    Object.assign(voidwalker, { region: 'void', voidwalk: true });

    resolveLavamancerRubble(game, 1, 2, 2);

    expect(submerged.damage).toBe(1);
    expect(voidwalker.damage).toBe(0);
  });

  it('attributes damage to Rubble so site protection applies and fire immunity does not', () => {
    const game = setup();
    const protectedUnit = minionAt(game, 'key-bearer', 1, 2);
    const salamander = minionAt(game, 'salamander', 3, 2, 'Lava Salamander');
    const key: Artifact = {
      id: 'key', kind: 'Artifact', name: 'Key to the City', owner: 1, player: 1,
      x: 1, y: 2, region: 'surface', carriedBy: protectedUnit.id,
    };
    protectedUnit.carrying.push(key.id);
    game.artifacts.push(key);
    resolveLavamancerRubble(game, 1, 2, 2);
    expect(protectedUnit.damage).toBe(0);
    expect(salamander.damage).toBe(1);
  });

  it('resolves all Rubble damage together before Sir Gawain death checks', () => {
    const game = setup();
    const ally = minionAt(game, 'ally', 2, 2);
    const gawain = minionAt(game, 'gawain', 3, 2, 'Sir Gawain');
    gawain.power = 2;
    game.decks[1].spellbook.push({ id: 'reward', kind: 'Spell', name: 'Reward', element: 'Air', cost: 1, threshold: {} });
    resolveLavamancerRubble(game, 1, 2, 2);
    expect(ally.damage).toBe(0);
    expect(game.board[2][3].units.some(unit => unit.id === gawain.id)).toBe(false);
    expect(game.handSpells[1].some(card => card.name === 'Reward')).toBe(true);
  });
});
