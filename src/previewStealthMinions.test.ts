import { describe, expect, it } from 'vitest'
import {
  activateAriaWraith, canSummonHere, effectiveRanged, fight, gainLanceToken, handleUnitSummoned,
  moveUnitTo, playUnitFromHand, refreshUnitArtifactPassives, shootProjectile,
  startGameForTest, unitAbilityValueNow, type Artifact, type Card, type Game, type Region, type Token,
} from './App'

type MinionCard = Extract<Card, { kind: 'Unit' }>

function setup(): Game {
  const game = startGameForTest({
    avatars: {
      1: { card: { id: 'a1', kind: 'Avatar', name: 'Avatar of Air', element: 'Air', power: 1, life: 20, code: 'AVATAR_AIR' } },
      2: { card: { id: 'a2', kind: 'Avatar', name: 'Avatar of Earth', element: 'Earth', power: 1, life: 20, code: 'AVATAR_EARTH' } },
    },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  })
  game.phase = 'Main'
  game.turn = 1
  game.turnNumber = 1
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Spire', controller: 1, elements: ['Air'], isWater: false }
  }
  return game
}

function minion(name: string, changes: Partial<MinionCard> = {}): MinionCard {
  return { id: name, kind: 'Unit', name, element: 'Air', cost: 3, threshold: { Air: 1 }, power: 3, atk: 3, def: 3, text: '', spellcaster: undefined, ...changes }
}

function add(game: Game, card: MinionCard, x = 2, y = 1, player: 1 | 2 = 1, region: Region = 'surface'): Token {
  const unit: Token = {
    ...card, id: `${card.id}-unit`, kind: 'Token', player, x, y, region, tapped: false,
    carrying: [], damage: 0, summonedThisTurn: false,
  }
  ;(unit as any)._srcCard = card
  game.board[y][x].units.push(unit)
  handleUnitSummoned(game, player, unit, card)
  return unit
}

function artifact(game: Game, id: string, x: number, y: number, region: Region = 'surface', player: 1 | 2 = 2): Artifact {
  const art: Artifact = { id, kind: 'Artifact', name: id, x, y, region, player, owner: player, carriedBy: null }
  game.artifacts.push(art)
  game.board[y][x].artifacts.push(art)
  return art
}

const whiteDeath = () => minion('The White Death', {
  power: 2, atk: 2, def: 2, cost: 2, threshold: { Air: 2 }, ranged: 3, stealth: true,
  // Broad text parsing may set this flag, but the ongoing ability is conditional.
  lethal: true, text: 'Ranged 3, Stealth\nLethal while Stealthed.',
})

describe('Aria Wraith preview rules', () => {
  it('spends Stealth, not a tap, to destroy all nearby artifacts and disabled minions of either player', () => {
    const game = setup()
    const wraith = add(game, minion('Aria Wraith', { power: 2, atk: 2, def: 2, stealth: true, text: 'Stealth\nBreak Stealth → Destroy all artifacts and disabled minions nearby.' }))
    wraith.summonedThisTurn = true
    wraith.tapped = true
    const ally = add(game, minion('Disabled ally'), 1, 1)
    const enemy = add(game, minion('Disabled enemy'), 3, 2, 2)
    ;(ally as any)._frozenHorrorDisabledUntilPid = 1
    ;(enemy as any)._frozenHorrorDisabledUntilPid = 1
    const awake = add(game, minion('Awake enemy'), 3, 1, 2)
    const underground = add(game, minion('Disabled underground', { burrowing: true }), 2, 1, 2, 'underground')
    ;(underground as any)._frozenHorrorDisabledUntilPid = 1
    artifact(game, 'Near enemy artifact', 3, 1)
    artifact(game, 'Near allied artifact', 1, 0, 'surface', 1)
    artifact(game, 'Far artifact', 4, 3)
    artifact(game, 'Underground artifact', 2, 1, 'underground')

    expect(activateAriaWraith(game, wraith)).toBe(true)
    expect(wraith.stealth).toBe(false)
    expect(wraith.tapped).toBe(true)
    expect(game.cemetery[1].some(card => card.name === ally.name)).toBe(true)
    expect(game.cemetery[2].some(card => card.name === enemy.name)).toBe(true)
    expect(game.board[1][3].units).toContain(awake)
    expect(game.board[1][2].units).toContain(underground)
    expect(game.artifacts.map(art => art.name).sort()).toEqual(['Far artifact', 'Underground artifact'])
    expect(activateAriaWraith(game, wraith)).toBe(false)
  })

  it('cannot activate without Stealth, while disabled or Silenced, or during the opponent turn', () => {
    for (const mode of ['no-mark', 'disabled', 'silenced', 'wrong-turn']) {
      const game = setup()
      const wraith = add(game, minion('Aria Wraith', { stealth: true, text: 'Stealth' }))
      if (mode === 'no-mark') wraith.stealth = false
      if (mode === 'disabled') (wraith as any)._frozenHorrorDisabledUntilPid = 1
      if (mode === 'silenced') (game as any)._tempSilencedUnits = { [wraith.id]: game.turnNumber }
      if (mode === 'wrong-turn') game.turn = 2
      artifact(game, 'Untouched artifact', 2, 1)
      expect(activateAriaWraith(game, wraith), mode).toBe(false)
      expect(game.artifacts).toHaveLength(1)
    }
  })
})

describe('The White Death preview rules', () => {
  it('keeps Stealth and conditional Lethal through basic movement', () => {
    const game = setup()
    const shooter = add(game, whiteDeath(), 0, 1)
    expect(effectiveRanged(game, shooter)).toBe(3)
    expect(unitAbilityValueNow(game, shooter, 'lethal')).toBe(1)
    expect(moveUnitTo(game, shooter, 1, 1, 'surface')).toBe(true)
    expect(shooter.stealth).toBe(true)
    expect(unitAbilityValueNow(game, shooter, 'lethal')).toBe(1)
    shooter.stealth = false
    expect(unitAbilityValueNow(game, shooter, 'lethal')).toBe(0)
  })

  it('is Lethal for its Stealthed ranged strike, then loses the mark', async () => {
    const game = setup()
    const shooter = add(game, whiteDeath(), 0, 1)
    const victim = add(game, minion('Large victim', { power: 7, atk: 7, def: 7 }), 3, 1, 2)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(game.cemetery[2].some(card => card.name === victim.name)).toBe(true)
    expect(victim.damage).toBe(2)
    expect(shooter.stealth).toBe(false)
    expect(unitAbilityValueNow(game, shooter, 'lethal')).toBe(0)
  })

  it('does not retain printed Lethal once revealed, but retains a Poisonous Dagger grant', async () => {
    const game = setup()
    const shooter = add(game, whiteDeath(), 0, 1)
    shooter.stealth = false
    const victim = add(game, minion('Survivor', { power: 7, atk: 7, def: 7 }), 1, 1, 2)
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(game.board[1][1].units).toContain(victim)
    expect(victim.damage).toBe(2)
    const dagger = artifact(game, 'Poisonous Dagger', 0, 1, 'surface', 1)
    dagger.carriedBy = shooter.id
    shooter.carrying.push(dagger.id)
    refreshUnitArtifactPassives(game, shooter)
    ;(game as any)._tempSilencedUnits = { [shooter.id]: game.turnNumber }
    expect(unitAbilityValueNow(game, shooter, 'lethal')).toBe(1)
  })

  it('does not kill through fully prevented damage', async () => {
    const game = setup()
    const shooter = add(game, whiteDeath(), 0, 1)
    const victim = add(game, minion('Warded victim', { power: 7, atk: 7, def: 7 }), 1, 1, 2)
    ;(victim as any)._ward = 1
    await shootProjectile(game, 1, shooter.id, 'E')
    expect(game.board[1][1].units).toContain(victim)
    expect(victim.damage).toBe(0)
    expect((victim as any)._ward).toBeUndefined()
    expect(shooter.stealth).toBe(false)
  })

  it('stops at its actual Ranged 3 limit and at intervening void', async () => {
    for (const voidInPath of [false, true]) {
      const game = setup()
      const shooter = add(game, whiteDeath(), 0, 1)
      const victim = add(game, minion('Out of reach'), voidInPath ? 3 : 4, 1, 2)
      if (voidInPath) game.board[1][2].site = null
      await shootProjectile(game, 1, shooter.id, 'E')
      expect(victim.damage).toBe(0)
      expect(game.board[1][victim.x].units).toContain(victim)
      expect(shooter.stealth).toBe(false)
    }
  })

  it('is Lethal for its initial melee strike and is revealed afterward', () => {
    const game = setup()
    const assassin = add(game, whiteDeath(), 1, 1)
    const victim = add(game, minion('Melee victim', { power: 7, atk: 0, def: 7 }), 1, 1, 2)
    fight(game, assassin, [victim], true)
    expect(game.cemetery[2].some(card => card.name === victim.name)).toBe(true)
    expect(victim.damage).toBe(2)
    expect(assassin.stealth).toBe(false)
  })

  it('a Lethal first strike removes its victim before that victim can counterstrike', () => {
    const game = setup()
    const assassin = add(game, whiteDeath(), 1, 1)
    gainLanceToken(game, assassin)
    const victim = add(game, minion('First strike victim', { power: 7, atk: 7, def: 7 }), 1, 1, 2)
    fight(game, assassin, [victim], true)
    expect(game.cemetery[2].some(card => card.name === victim.name)).toBe(true)
    expect(victim.damage).toBe(3)
    expect(game.board[1][1].units).toContain(assassin)
    expect(assassin.damage).toBe(0)
  })
})

describe('Lone Wolf preview rules', () => {
  it('may be cast at an enemy site, but never with an allied minion or avatar nearby in that region', () => {
    const game = setup()
    const wolf = minion('Lone Wolf', { stealth: true, text: 'Stealth\nCan and must be cast to any location without allies nearby.' })
    game.board[1][0].site!.controller = 2
    add(game, minion('Enemy'), 0, 1, 2)
    expect(canSummonHere(game, 1, 0, 1, 'surface', wolf)).toBe(true)
    const undergroundAlly = add(game, minion('Underground ally', { burrowing: true }), 1, 1, 1, 'underground')
    expect(canSummonHere(game, 1, 0, 1, 'surface', wolf)).toBe(true)
    expect(canSummonHere(game, 1, 0, 1, 'underground', wolf)).toBe(false)
    undergroundAlly.region = 'surface'
    expect(canSummonHere(game, 1, 0, 1, 'surface', wolf)).toBe(false)
    const avatar = game.avatars[1]
    expect(canSummonHere(game, 1, avatar.x, avatar.y, 'surface', wolf)).toBe(false)
  })

  it('allows only actual locations, including Rubble, without granting survival keywords', () => {
    const game = setup()
    const wolf = minion('Lone Wolf', { stealth: true })
    expect(canSummonHere(game, 1, 0, 1, 'underground', wolf)).toBe(true)
    expect(canSummonHere(game, 1, 0, 1, 'underwater', wolf)).toBe(false)
    expect(canSummonHere(game, 1, 0, 1, 'void', wolf)).toBe(false)
    game.board[1][0].site!.rubble = true
    expect(canSummonHere(game, 1, 0, 1, 'surface', wolf)).toBe(true)
    game.board[1][0].site = null
    expect(canSummonHere(game, 1, 0, 1, 'void', wolf)).toBe(true)
    expect(canSummonHere(game, 1, 0, 1, 'surface', wolf)).toBe(false)
  })

  it('can be cast from hand onto an opponent site and acquires Stealth normally', async () => {
    const game = setup()
    const wolf = minion('Lone Wolf', { stealth: true, text: 'Stealth\nCan and must be cast to any location without allies nearby.' })
    game.board[1][0].site!.controller = 2
    // This ally blocks the underground option, avoiding a modal in this fixture
    // while verifying that allies in another region do not block the surface.
    add(game, minion('Buried ally', { burrowing: true }), 0, 1, 1, 'underground')
    game.handSpells[1].push(wolf)
    ;(game as any)._pendingUnitMode = { pid: 1, cardId: wolf.id, region: 'surface', source: 'hand' }
    await playUnitFromHand(game, 1, 0, 1, 'surface')
    expect(game.handSpells[1]).not.toContain(wolf)
    const summoned = game.board[1][0].units.find(unit => unit.name === 'Lone Wolf')
    expect(summoned).toBeDefined()
    expect((summoned as Token).stealth).toBe(true)
  })

  it('dies underground and is banished in the void without the relevant survival ability', () => {
    for (const region of ['underground', 'void'] as Region[]) {
      const game = setup()
      if (region === 'void') game.board[1][0].site = null
      const wolf = add(game, minion('Lone Wolf', { stealth: true, text: 'Stealth' }), 0, 1, 1, region)
      expect(game.board[1][0].units).not.toContain(wolf)
      expect((region === 'void' ? game.banished[1] : game.cemetery[1]).some(card => card.name === 'Lone Wolf')).toBe(true)
    }
  })
})
