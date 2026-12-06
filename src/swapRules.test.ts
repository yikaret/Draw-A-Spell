import { describe, expect, it } from 'vitest';
import {
  availableMana, beginCastFromHand, grantWard, resolvePendingPlayOnCell, startGameForTest, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const swap: Extract<Card, { kind: 'Spell' }> = {
  id: 'swap-card', name: 'Swap', kind: 'Spell', element: 'Water', cost: 3, threshold: {},
};

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, name: 'Sorcerer', kind: 'Avatar', element: 'Water', power: 1, life: 20, code: 'SORCERER',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.phase = 'Main';
  game.turn = 1;
  game.viewRegion = 'surface';
  game.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { id: `site-${x}-${y}`, name: 'Steppe', type: 'Site', isWater: false, controller: 1, elements: [] };
  }));
  game.handSpells[1].push(swap);
  return game;
}

function addMinion(game: Game, name: string, x: number, y: number, extra: Partial<Token> = {}): Token {
  const minion: Token = {
    id: name, name, x, y, player: 2, kind: 'Token', element: 'Water', power: 2, atk: 2, def: 2,
    damage: 0, tapped: false, carrying: [], region: 'surface', ...extra,
  };
  game.board[y][x].units.push(minion);
  return minion;
}

function addArtifact(game: Game, name: string, x: number, y: number, extra: Partial<Artifact> = {}): Artifact {
  const artifact: Artifact = { id: name, name, x, y, kind: 'Artifact', owner: 2, player: 2, region: 'surface', carriedBy: null, ...extra };
  game.artifacts.push(artifact);
  if (artifact.carriedBy) {
    const bearer = game.board.flatMap(row => row.flatMap(cell => cell.units)).find(unit => unit.id === artifact.carriedBy);
    bearer!.carrying.push(artifact.id);
  } else game.board[y][x].artifacts.push(artifact);
  return artifact;
}

async function castFromHand(game: Game, x: number, y: number, select: (labels: string[]) => number | null = () => 0) {
  return withModalQueueForTest(request => {
    if (request.kind === 'confirm') request.resolve(true);
    if (request.kind === 'single') {
      const choice = select(request.options.map(option => option.label));
      request.resolve(choice == null ? null : request.options[choice]?.value);
    }
  }, async () => {
    await beginCastFromHand(game, 1, swap.id);
    await resolvePendingPlayOnCell(game, x, y);
  });
}

describe('Swap target declaration and simultaneous teleport', () => {
  it('accepts an artifact-only first tile and exchanges a minion with that artifact', async () => {
    const game = setup();
    const minion = addMinion(game, 'Minion', 1, 1);
    const artifact = addArtifact(game, 'Bronze Spear', 3, 2);
    const mana = availableMana(game, 1);

    await castFromHand(game, artifact.x, artifact.y);

    expect([minion.x, minion.y]).toEqual([3, 2]);
    expect([artifact.x, artifact.y]).toEqual([1, 1]);
    expect(game.board[2][3].units).toContain(minion);
    expect(game.board[1][1].artifacts).toContain(artifact);
    expect(game.handSpells[1]).not.toContain(swap);
    expect(availableMana(game, 1)).toBe(mana - swap.cost);
  });

  it('requires an eligible Blasted Oak first and another target at its location second', async () => {
    const game = setup();
    const minion = addMinion(game, 'Distant minion', 1, 1);
    const oakCompanion = addMinion(game, 'Oak companion', 3, 2);
    const oak = addArtifact(game, 'Blasted Oak', 3, 2, { isMonument: true });
    const mana = availableMana(game, 1);

    await castFromHand(game, minion.x, minion.y);
    expect(game.handSpells[1]).toContain(swap);
    expect(availableMana(game, 1)).toBe(mana);

    await castFromHand(game, oak.x, oak.y, labels => {
      expect(labels).toHaveLength(0);
      return null;
    });
    expect(game.handSpells[1]).not.toContain(swap);
    expect(game.log).toContain('Swap exchanges Blasted Oak with Oak companion.');
    expect(game.board[2][3].units).toContain(oakCompanion);
    expect(game.board[1][1].units).toContain(minion);
  });

  it('can exchange carried artifacts in place after the caster gains Truesight', async () => {
    const game = setup();
    const hidden = addMinion(game, 'Hidden bearer', 1, 1, { stealth: true });
    const ally = addMinion(game, 'Allied bearer', 1, 1, { player: 1 });
    const secret = addArtifact(game, 'Hidden spear', 1, 1, { carriedBy: hidden.id });
    const outgoing = addArtifact(game, 'Allied spear', 1, 1, { carriedBy: ally.id, player: 1, owner: 1 });
    let firstLabels: string[] = [];
    await castFromHand(game, hidden.x, hidden.y, labels => {
      firstLabels = labels;
      return null;
    });
    expect(firstLabels.map(label => label.split(' (')[0])).toEqual([ally.name, outgoing.name]);
    expect(game.handSpells[1]).toContain(swap);

    const caster = game.avatars[1];
    addArtifact(game, 'Truesight Crossbow', caster.x, caster.y, { carriedBy: caster.id, player: 1, owner: 1 });
    const choices = [secret.name, outgoing.name];
    await castFromHand(game, hidden.x, hidden.y, labels => {
      const chosen = choices.shift();
      const index = labels.findIndex(label => label.startsWith(`${chosen} (`));
      expect(index, `${chosen} was missing from ${labels.join(', ')}`).toBeGreaterThanOrEqual(0);
      return index;
    });
    expect(choices).toEqual([]);
    expect(game.log).toContain('Swap exchanges Hidden spear with Allied spear.');
    expect(secret).toMatchObject({ carriedBy: ally.id, owner: 2, player: 1 });
    expect(outgoing).toMatchObject({ carriedBy: hidden.id, owner: 1, player: 2 });
    expect(ally.carrying).toEqual([secret.id]);
    expect(hidden.carrying).toEqual([outgoing.id]);
    expect(game.handSpells[1]).not.toContain(swap);
  });

  it('keeps the spell and mana when the second choice is cancelled and excludes immovable and cross-region objects', async () => {
    const game = setup();
    const minion = addMinion(game, 'First minion', 1, 1);
    const far = addMinion(game, 'Another minion', 2, 2);
    const third = addArtifact(game, 'Bronze Spear', 3, 3);
    addArtifact(game, 'Iron Man Talus', 3, 1, { isMonument: true });
    addMinion(game, 'Burrowed minion', 2, 1, { region: 'underground', burrowing: true });
    const mana = availableMana(game, 1);

    await castFromHand(game, minion.x, minion.y, labels => {
      expect(labels.map(label => label.split(' (')[0])).toEqual([far.name, third.name]);
      expect(availableMana(game, 1)).toBe(mana);
      return null;
    });
    expect(game.handSpells[1]).toContain(swap);
    expect(availableMana(game, 1)).toBe(mana);
    expect(game.board[1][1].units).toContain(minion);
    expect(game.board[2][2].units).toContain(far);
    expect(game.board[3][3].artifacts).toContain(third);
  });

  it('breaks a target’s Ward without moving either object', async () => {
    const game = setup();
    const enemy = addMinion(game, 'Warded enemy', 1, 1);
    const artifact = addArtifact(game, 'Bronze Spear', 3, 2);
    grantWard(enemy);

    expect(await runSpell(game, 1, swap, { kind: 'click', x: enemy.x, y: enemy.y })).toBe(true);
    expect(game.log).toContain('Ward breaks to protect Warded enemy from Swap.');
    expect(game.board[1][1].units).toContain(enemy);
    expect(game.board[2][3].artifacts).toContain(artifact);
  });

  it('rechecks both declared targets before committing the cast', async () => {
    const game = setup();
    const first = addMinion(game, 'First minion', 1, 1);
    addMinion(game, 'Another minion', 2, 2);
    const artifact = addArtifact(game, 'Bronze Spear', 3, 3);
    const mana = availableMana(game, 1);

    await castFromHand(game, first.x, first.y, labels => {
      game.artifacts = game.artifacts.filter(obj => obj.id !== artifact.id);
      game.board[3][3].artifacts = [];
      return labels.findIndex(label => label.startsWith(artifact.name));
    });
    expect(game.handSpells[1]).toContain(swap);
    expect(availableMana(game, 1)).toBe(mana);
    expect(game.board[1][1].units).toContain(first);
  });

  it('teleports a Megamoeba by its selected part and rotates the whole footprint and its carried spell gear', async () => {
    const game = setup();
    const oversized = addMinion(game, 'Megamoeba', 1, 0);
    const artifact = addArtifact(game, 'Bronze Spear', 3, 2);
    const gear = addArtifact(game, 'Carried gear', 1, 1, { carriedBy: oversized.id });
    const locations = [
      { x: 1, y: 0, region: 'surface' }, { x: 1, y: 1, region: 'surface' }, { x: 2, y: 1, region: 'surface' },
    ];
    Object.assign(oversized, { _multiTileLocations: locations });
    game.board[1][1].units.push(oversized);
    game.board[1][2].units.push(oversized);

    await castFromHand(game, 2, 1, labels => {
      const orientation = labels.findIndex(label => label.endsWith('90°') && !label.endsWith('270°'));
      if (orientation >= 0) return orientation;
      const spear = labels.findIndex(label => label.startsWith(`${artifact.name} (`));
      expect(spear).toBeGreaterThanOrEqual(0);
      return spear;
    });
    expect(game.handSpells[1]).not.toContain(swap);
    expect(artifact).toMatchObject({ x: 2, y: 1, region: 'surface' });
    expect(gear).toMatchObject({ x: 3, y: 1, region: 'surface', carriedBy: oversized.id });
    expect(game.board[0][1].units).not.toContain(oversized);
    expect(game.board[1][1].units).not.toContain(oversized);
    expect(game.board[1][2].units).not.toContain(oversized);
    expect(game.board[1][4].units).toContain(oversized);
    expect(game.board[1][3].units).toContain(oversized);
    expect(game.board[2][3].units).toContain(oversized);
  });
});
