import { describe, expect, it } from 'vitest'
import {
  cpuLineTargetsInDirection, shootProjectile, startGameForTest,
  type Card, type Game, type Token,
} from './App'

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER' })
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  })
  game.turn = 1; game.phase = 'Main'; game.turnNumber = 1
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Spire', controller: 1, elements: ['Air'], isWater: false }
  }
  return game
}

function add(game: Game, id: string, x: number, changes: Partial<Token> = {}): Token {
  const token: Token = {
    id, kind: 'Token', name: id, player: 2, element: 'Air', x, y: 1, region: 'surface',
    power: 6, atk: 6, def: 6, damage: 0, carrying: [], tapped: false, summonedThisTurn: false, ...changes,
  }
  ;(token as any)._srcCard = { id: `${id}-card`, kind: 'Unit', name: id, element: 'Air', cost: 1, threshold: {}, spellcaster: undefined, power: token.power, ranged: token.ranged, text: '' }
  game.board[token.y][token.x].units.push(token)
  return token
}

function archer(game: Game, range = 3, x = 0): Token {
  return add(game, 'Archer', x, { player: 1, power: 1, atk: 1, def: 1, ranged: range })
}

describe('Ranged projectiles begin in the shooting location (Codex Projectile)', () => {
  it('hits an enemy at zero steps, ignoring the shooter and its allies at the origin', async () => {
    const game = setup()
    const shooter = archer(game)
    const ally = add(game, 'Origin ally', 0, { player: 1 })
    const enemy = add(game, 'Origin enemy', 0)
    const farther = add(game, 'Farther enemy', 1)
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')?.target).toBe(enemy)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(enemy.damage).toBe(1)
    expect(ally.damage).toBe(0)
    expect(shooter.damage).toBe(0)
    expect(farther.damage).toBe(0)
    expect(shooter.tapped).toBe(true)
  })

  it('ignores only allies at the origin, then can hit an enemy one step away', async () => {
    const game = setup()
    const shooter = archer(game, 1)
    const ally = add(game, 'Origin ally', 0, { player: 1 })
    const enemy = add(game, 'Adjacent enemy', 1)
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')?.target).toBe(enemy)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(ally.damage).toBe(0)
    expect(enemy.damage).toBe(1)
  })

  it('does not ignore an ally encountered after leaving the origin', async () => {
    const game = setup()
    const shooter = archer(game)
    const ally = add(game, 'Adjacent ally', 1, { player: 1 })
    const enemy = add(game, 'Enemy beyond ally', 2)
    const predicted = cpuLineTargetsInDirection(game, 1, shooter, 'E')
    expect(predicted?.target).toBe(ally)
    expect(predicted!.score).toBeLessThan(0)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(ally.damage).toBe(1)
    expect(enemy.damage).toBe(0)
  })

  it('flies past a Stealthed origin enemy but not a visible enemy farther along', async () => {
    const game = setup()
    const shooter = archer(game)
    const hidden = add(game, 'Hidden origin enemy', 0, { stealth: true })
    const enemy = add(game, 'Visible enemy', 1)
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')?.target).toBe(enemy)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(hidden.damage).toBe(0)
    expect(enemy.damage).toBe(1)
  })

  it('collides with a Warded origin enemy and breaks its Ward rather than passing through', async () => {
    const game = setup()
    const shooter = archer(game)
    const ally = add(game, 'Warded origin ally', 0, { player: 1 })
    const enemy = add(game, 'Warded origin enemy', 0)
    const farther = add(game, 'Farther enemy', 1)
    ;(ally as any)._ward = 1
    ;(enemy as any)._ward = 1
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')?.target).toBe(enemy)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(enemy.damage).toBe(0)
    expect((enemy as any)._ward ?? 0).toBe(0)
    expect((ally as any)._ward).toBe(1)
    expect(farther.damage).toBe(0)
  })

  it('does not spend a Ranged step inspecting the starting location', async () => {
    const game = setup()
    const shooter = archer(game, 3)
    add(game, 'Origin ally', 0, { player: 1 })
    const enemy = add(game, 'Enemy at maximum range', 3)
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')?.target).toBe(enemy)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(enemy.damage).toBe(1)
  })

  it('still stops after Ranged N actual steps', async () => {
    const game = setup()
    const shooter = archer(game, 3)
    const enemy = add(game, 'Enemy beyond maximum range', 4)
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')).toBeNull()
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(enemy.damage).toBe(0)
  })

  it('can hit an origin enemy even when firing off a board edge', async () => {
    const game = setup()
    const shooter = archer(game, 1, 4)
    const enemy = add(game, 'Origin enemy', 4)
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')?.target).toBe(enemy)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(enemy.damage).toBe(1)
  })

  it('checks only the shooting region at the origin', async () => {
    const game = setup()
    const shooter = archer(game, 1)
    const buried = add(game, 'Buried origin enemy', 0, { region: 'underground', burrowing: true })
    const enemy = add(game, 'Surface enemy', 1)
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')?.target).toBe(enemy)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(buried.damage).toBe(0)
    expect(enemy.damage).toBe(1)
  })

  it('cannot use a nonexistent Ranged ability simply because an enemy shares its location', async () => {
    const game = setup()
    const shooter = archer(game, 0)
    const enemy = add(game, 'Origin enemy', 0)
    expect(cpuLineTargetsInDirection(game, 1, shooter, 'E')).toBeNull()
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(enemy.damage).toBe(0)
    expect(shooter.tapped).toBe(false)
  })
})
