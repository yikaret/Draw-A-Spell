import { describe, expect, it } from 'vitest';
import {
  dropArtifacts, pickUpArtifacts, resolveImmediateSpell, resolveMoveAndAttack, startGameForTest,
  withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';

function setup() {
  const avatar: Extract<Card, { kind: 'Avatar' }> = {
    id: 'sorcerer', kind: 'Avatar', name: 'Sorcerer', power: 1, life: 20, code: 'SORCERER', element: 'Earth',
  };
  const game = startGameForTest({
    avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  for (const [y, row] of game.board.entries()) {
    for (const [x, cell] of row.entries()) cell.site = {
      id: `site-${x}-${y}`, type: 'Site', name: 'Valley', controller: 1, isWater: false, elements: ['Earth'],
    };
  }
  return game;
}

function minion(game: Game, name: string, x: number, y: number, player: 1 | 2 = 1): Token {
  const unit: Token = {
    id: name, name, kind: 'Token', player, x, y, region: 'surface', element: 'Earth',
    power: 5, damage: 0, tapped: false, carrying: [],
  };
  game.board[y][x].units.push(unit);
  return unit;
}

function artifact(game: Game, name: string, x: number, y: number, bearer?: Token): Artifact {
  const item: Artifact = {
    id: name, kind: 'Artifact', name, owner: 1, player: bearer?.player ?? null, x, y,
    region: 'surface', carriedBy: bearer?.id ?? null,
  };
  game.artifacts.push(item);
  if (bearer) bearer.carrying.push(item.id);
  else game.board[y][x].artifacts.push(item);
  return item;
}

async function drop(game: Game, unit: Token) {
  await withModalQueueForTest(prompt => {
    if (prompt.kind !== 'multi') throw new Error(prompt.title);
    expect(prompt.title).toBe('Drop Artifacts');
    prompt.resolve(prompt.options.map(option => option.value));
  }, () => dropArtifacts(game, unit.player, unit.id));
}

describe('Pick Up, Move and Drop are not realm interactions by themselves', () => {
  it.each(['pickup', 'move', 'handoff'] as const)('permits Drop after %s without removing the tap cost of movement', async sequence => {
    const game = setup();
    const carrier = minion(game, 'Carrier', 1, 2);
    const receiver = minion(game, 'Receiver', 1, 1);
    Object.assign(carrier, { charge: true, summonedThisTurn: true, stealth: true });
    const boulder = artifact(game, 'Rolling Boulder', 1, 2, sequence === 'move' ? carrier : undefined);

    if (sequence !== 'move') await pickUpArtifacts(game, 1, carrier.id);
    expect(boulder.carriedBy).toBe(carrier.id);
    if (sequence !== 'pickup') await resolveMoveAndAttack(game, 1, carrier.id, receiver, { skipAttack: true });
    expect(carrier.y).toBe(sequence === 'pickup' ? 2 : 1);
    expect(carrier.tapped).toBe(sequence !== 'pickup');

    await drop(game, carrier);
    expect(carrier.interactedThisTurn).toBeFalsy();
    expect(carrier.stealth).toBe(true);
    expect(boulder.carriedBy).toBeNull();
    expect(game.board[carrier.y][carrier.x].artifacts).toContain(boulder);
    if (sequence !== 'pickup') {
      await pickUpArtifacts(game, 1, receiver.id);
      expect(boulder.carriedBy).toBe(receiver.id);
    }
  });

  it('tracks Pick Up and Drop as separate once-per-turn actions', async () => {
    const game = setup();
    const carrier = minion(game, 'Carrier', 1, 2);
    const boulder = artifact(game, 'Rolling Boulder', 1, 2);
    const keep = artifact(game, 'Sword and Shield', 1, 2, carrier);
    await pickUpArtifacts(game, 1, carrier.id);
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'multi') throw new Error(prompt.title);
      prompt.resolve([prompt.options.find(option => option.label === boulder.name)!.value]);
    }, () => dropArtifacts(game, 1, carrier.id));
    expect(boulder.carriedBy).toBeNull();
    await pickUpArtifacts(game, 1, carrier.id);
    expect(boulder.carriedBy).toBeNull();
    await drop(game, carrier);
    expect(keep.carriedBy).toBe(carrier.id);
    expect(game.log[0]).toContain('Drop can only be used once');

    game.turnNumber++;
    await pickUpArtifacts(game, 1, carrier.id);
    expect(boulder.carriedBy).toBe(carrier.id);
    await drop(game, carrier);
    expect([boulder.carriedBy, keep.carriedBy]).toEqual([null, null]);
  });

  it('still blocks Drop after a real strike', async () => {
    const game = setup();
    const carrier = minion(game, 'Carrier', 1, 2);
    const enemy = minion(game, 'Enemy', 1, 1, 2);
    const boulder = artifact(game, 'Rolling Boulder', 1, 2, carrier);
    enemy.atk = 1;
    enemy.def = 8;

    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'confirm') throw new Error(prompt.title);
      prompt.resolve(prompt.title !== 'Defend');
    }, () => resolveMoveAndAttack(game, 1, carrier.id, enemy, { preferredTargetUnitId: enemy.id }));
    expect(enemy.damage).toBe(5);
    expect(carrier.interactedThisTurn).toBe(true);
    await drop(game, carrier);
    expect(boulder.carriedBy).toBe(carrier.id);
    expect(game.log[0]).toContain('already interacted');
  });

  it('blocks Drop for the actual caster of Magic, not a different allied unit', async () => {
    const game = setup();
    const caster = minion(game, 'Caster', 1, 2);
    const other = minion(game, 'Other ally', 2, 2);
    caster.spellcaster = true;
    const boulder = artifact(game, 'Rolling Boulder', 1, 2, caster);
    const sword = artifact(game, 'Sword and Shield', 2, 2, other);
    const research: Extract<Card, { kind: 'Spell' }> = {
      id: 'research', kind: 'Spell', name: 'Research', cost: 0, threshold: {}, element: 'Earth',
    };
    game.handSpells[1].push(research);
    game.decks[1].spellbook.push({ ...research, id: 'to-draw' });
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'confirm') throw new Error(prompt.title);
      prompt.resolve(true);
    }, () => resolveImmediateSpell(game, 1, research, { forcedCaster: caster }));
    expect(game.cemetery[1]).toContainEqual(expect.objectContaining({ id: research.id }));
    expect(caster.interactedThisTurn).toBe(true);
    expect(other.interactedThisTurn).toBeFalsy();
    await drop(game, caster);
    expect(boulder.carriedBy).toBe(caster.id);
    await drop(game, other);
    expect(sword.carriedBy).toBeNull();
  });
});
