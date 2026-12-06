import { describe, expect, it, vi } from 'vitest'
import previews from './data/newCards.preview.json'
import {
  activateTrapSite, availableMana, beginTurnForTest, cpuTryActivatedTactics, forcePlaceSite, isSiteWater, mapRowToCard,
  spendMana, startGameForTest, type Artifact, type Card, type Game, type Region,
  type Token, type TrapActivationOptions,
} from './App'
import { AggroProfile } from './ai/profiles'

const NAMES = ['Deep Snow', 'Icicle Dome', 'Combusting Busts', 'Springstem Meadow'] as const
type TrapName = typeof NAMES[number]

function setup(name: TrapName): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER' })
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  })
  game.turn = 1
  game.turnNumber = 1
  game.phase = 'Main'
  game.firstTurnSiteLock[1] = false
  ;(game as any)._cpuPlayerIds = []
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Spire', controller: 1, elements: ['Air'], isWater: false }
  }
  const row = previews.cards.find(entry => entry.definition.name === name)!.definition
  const card = mapRowToCard(row as any)
  if (!card || card.kind !== 'Site') throw new Error(`Missing playable ${name} preview`)
  forcePlaceSite(game, 1, 2, 2, card)
  return game
}

function unit(game: Game, id: string, x = 3, y = 2, changes: Partial<Token> = {}): Token {
  const token: Token = {
    id, kind: 'Token', name: id, element: 'Air', player: 2, x, y, region: 'surface',
    tapped: false, summonedThisTurn: false, power: 8, atk: 8, def: 8, damage: 0, carrying: [], ...changes,
  }
  ;(token as any)._srcCard = { id: `${id}-card`, kind: 'Unit', name: id, element: 'Air', cost: 2, threshold: {}, power: 8, atk: 8, def: 8, spellcaster: undefined, text: token.immobile ? 'Immobile' : token.airborne ? 'Airborne' : '' }
  game.board[y][x].units.push(token)
  return token
}

function protect(game: Game, token: Token): Artifact {
  const key: Artifact = { id: `key-${token.id}`, kind: 'Artifact', name: 'Key to the City', player: token.player, owner: token.player, x: token.x, y: token.y, region: token.region, carriedBy: token.id }
  game.artifacts.push(key)
  token.carrying.push(key.id)
  return key
}

function moveAvatar(game: Game, pid: 1 | 2, x: number, y: number): void {
  const avatar = game.avatars[pid]
  for (const cell of game.board.flat()) cell.units = cell.units.filter(other => other.id !== avatar.id)
  avatar.x = x; avatar.y = y; avatar.region = 'surface'; avatar.tapped = false
  game.board[y][x].units.push(avatar)
}

function water(game: Game, x: number, y: number): void {
  game.board[y][x].site!.elements = ['Water']
  game.board[y][x].site!.isWater = true
}

function wall(game: Game, name: string): void {
  game.auras.push({ id: `wall-${name}`, name, kind: 'Aura', player: 1, element: 'Air',
    anchor: { x: 2, y: 2 }, shape: 'border', borderDir: 'E', effect: {} } as any)
}

function options(name: TrapName, target: Token): TrapActivationOptions {
  if (name === 'Icicle Dome') return { targetId: target.id }
  if (name === 'Springstem Meadow') return { targetId: target.id, destinationX: 3, destinationY: 2 }
  return { targetX: 3, targetY: 2 }
}

describe('Preview Trap activation transactions', () => {
  it.each(NAMES)('pays the printed %s cost exactly once and reveals the source', async name => {
    const game = setup(name)
    const target = unit(game, 'Target', name === 'Springstem Meadow' ? 2 : 3, 2, { immobile: true })
    const mana = availableMana(game, 1)
    expect(await activateTrapSite(game, 1, 2, 2, options(name, target))).toBe(true)
    expect(availableMana(game, 1)).toBe(mana - (name === 'Combusting Busts' ? 4 : 1))
    expect(game.board[2][2].site!.name).toBe(name)
    expect(game.board[2][2].site!.trap!.faceDown).toBe(false)
    expect(await activateTrapSite(game, 1, 2, 2, options(name, target))).toBe(false)
    expect((game as any)._pendingTrapActivation).toBeUndefined()
  })

  it.each(NAMES)('canceling %s preserves the hidden site and mana', async name => {
    const game = setup(name)
    unit(game, 'Target', name === 'Springstem Meadow' ? 2 : 3, 2, { immobile: true })
    const mana = availableMana(game, 1)
    const cancel = vi.fn(async () => null)
    expect(await activateTrapSite(game, 1, 2, 2, { chooseOne: cancel })).toBe(false)
    expect(cancel).toHaveBeenCalledOnce()
    expect(availableMana(game, 1)).toBe(mana)
    expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
    expect((game as any)._pendingTrapActivation).toBeUndefined()
  })

  it.each(['turn', 'silence', 'asleep', 'winner', 'mana', 'target-site'] as const)(
    'revalidates changed %s while a choice is pending, before paying or revealing', async scenario => {
      const game = setup('Deep Snow')
      const target = unit(game, 'Target')
      const choose = vi.fn(async () => {
        if (scenario === 'turn') game.turn = 2
        if (scenario === 'silence') (game as any)._leadworksSilence = [{ x: 2, y: 2, expiresOnPid: 2 }]
        if (scenario === 'asleep') (game.board[2][2].site as any)._dreamQuestAsleep = true
        if (scenario === 'winner') game.winner = 2
        if (scenario === 'mana') spendMana(game, 1, availableMana(game, 1))
        if (scenario === 'target-site') game.board[2][3].site = null
        return [3, 2] as [number, number]
      })
      expect(await activateTrapSite(game, 1, 2, 2, { chooseOne: choose as any })).toBe(false)
      expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
      expect(target.tapped).toBe(false)
      expect((game as any)._manaTally?.spent?.[1] ?? 0).toBe(scenario === 'mana' ? 20 : 0)
      expect((game as any)._pendingTrapActivation).toBeUndefined()
    },
  )

  it.each(['source', 'controller', 'trap-card', 'target-unit'] as const)(
    'revalidates changed %s for an Icicle Dome selection', async scenario => {
      const game = setup('Icicle Dome')
      const target = unit(game, 'Immobile target', 3, 2, { immobile: true })
      const mana = availableMana(game, 1)
      const choose = vi.fn(async () => {
        const source = game.board[2][2].site!
        if (scenario === 'source') game.board[2][2].site = { ...source, id: 'replaced-site' }
        if (scenario === 'controller') source.controller = 2
        if (scenario === 'trap-card') source.trap!.card!.id = 'replacement-card'
        if (scenario === 'target-unit') target.immobile = false
        return target.id
      })
      expect(await activateTrapSite(game, 1, 2, 2, { chooseOne: choose as any })).toBe(false)
      expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
      expect(game.board[2][3].units).toContain(target)
      expect((game as any)._manaTally?.spent?.[1] ?? 0).toBe(0)
      if (scenario !== 'controller') expect(availableMana(game, 1)).toBe(mana)
    },
  )

  it.each(['silence', 'asleep', 'wrong-turn', 'insufficient-mana', 'finished'] as const)(
    'refuses to start a trap activation when %s', async scenario => {
      const game = setup('Combusting Busts')
      unit(game, 'Target')
      if (scenario === 'silence') (game as any)._leadworksSilence = [{ x: 2, y: 2, expiresOnPid: 2 }]
      if (scenario === 'asleep') (game.board[2][2].site as any)._dreamQuestAsleep = true
      if (scenario === 'wrong-turn') game.turn = 2
      if (scenario === 'insufficient-mana') spendMana(game, 1, availableMana(game, 1) - 3)
      if (scenario === 'finished') game.winner = 2
      expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2 })).toBe(false)
      expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
    },
  )
})

describe('Deep Snow', () => {
  it('taps minions on both levels of a target site, skips the next untap only, and does not tap an Avatar or protected minion', async () => {
    const game = setup('Deep Snow')
    const surface = unit(game, 'Surface')
    const buried = unit(game, 'Buried', 3, 2, { region: 'underground', burrowing: true })
    const protectedUnit = unit(game, 'Protected')
    protect(game, protectedUnit)
    moveAvatar(game, 2, 3, 2)
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2 })).toBe(true)
    expect(surface.tapped).toBe(true)
    expect(buried.tapped).toBe(true)
    expect(protectedUnit.tapped).toBe(false)
    expect(game.avatars[2].tapped).toBe(false)
    game.turn = 2
    beginTurnForTest(game)
    expect(surface.tapped).toBe(true)
    expect(surface.skipUntapOnce).toBe(false)
    beginTurnForTest(game)
    expect(surface.tapped).toBe(false)
    expect(buried.tapped).toBe(false)
  })

  it('can choose its own square and affects underwater minions when targeting a water site', async () => {
    const current = setup('Deep Snow')
    const here = unit(current, 'Here', 2, 2)
    expect(await activateTrapSite(current, 1, 2, 2, { targetX: 2, targetY: 2 })).toBe(true)
    expect(here.tapped).toBe(true)
    const game = setup('Deep Snow')
    water(game, 3, 2)
    const submerged = unit(game, 'Submerged', 3, 2, { region: 'underwater', submerge: true })
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2 })).toBe(true)
    expect(submerged.tapped).toBe(true)
  })

  it('breaks an enemy target site’s Ward instead of affecting the site, but allows targeting a friendly Warded site', async () => {
    for (const owner of [1, 2] as const) {
      const game = setup('Deep Snow')
      const target = unit(game, 'Target')
      const site = game.board[2][3].site!
      site.controller = owner
      ;(site as any)._ward = 1
      expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2 })).toBe(true)
      expect(target.tapped).toBe(owner === 1)
      expect((site as any)._ward ?? 0).toBe(owner === 1 ? 1 : 0)
    }
  })
})

describe('Icicle Dome', () => {
  it.each(['disabled', 'printed-immobile', 'granted-immobile'] as const)('destroys an adjacent %s minion', async condition => {
    const game = setup('Icicle Dome')
    const target = unit(game, 'Target')
    if (condition === 'disabled') (target as any)._frozenHorrorDisabledUntilPid = 1
    if (condition === 'printed-immobile') target.immobile = true
    if (condition === 'granted-immobile') (target as any)._immobileUnit = true
    expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id })).toBe(true)
    expect(game.board[2][3].units).not.toContain(target)
    expect(game.cemetery[2].some(card => card.name === target.name)).toBe(true)
  })

  it('honors site protection and source regions and cannot target an Avatar or merely tapped minion', async () => {
    const game = setup('Icicle Dome')
    const protectedUnit = unit(game, 'Protected', 3, 2, { immobile: true })
    protect(game, protectedUnit)
    const tapped = unit(game, 'Tapped only', 1, 2, { tapped: true })
    water(game, 2, 1)
    const underwater = unit(game, 'Underwater', 2, 1, { immobile: true, submerge: true, region: 'underwater' })
    moveAvatar(game, 2, 3, 2)
    for (const target of [protectedUnit, tapped, underwater, game.avatars[2]]) {
      expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id })).toBe(false)
    }
    ;(game.board[2][2].site as any).floodedByPid = 1
    game.board[2][2].site!.isWater = true
    expect(await activateTrapSite(game, 1, 2, 2, { targetId: underwater.id })).toBe(true)
    expect(game.cemetery[2].some(card => card.name === underwater.name)).toBe(true)
    expect(isSiteWater(game, game.board[2][2].site, 2, 2)).toBe(true)
  })

  it('breaks a legal immobile target’s Ward instead of destroying it', async () => {
    const game = setup('Icicle Dome')
    const target = unit(game, 'Warded Immobile', 3, 2, { immobile: true })
    ;(target as any)._ward = 1
    expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id })).toBe(true)
    expect(game.board[2][3].units).toContain(target)
    expect((target as any)._ward ?? 0).toBe(0)
  })
})

describe('Combusting Busts', () => {
  it('defaults to another adjacent surface location and damages units of both players, not underground or protected units', async () => {
    const game = setup('Combusting Busts')
    const enemy = unit(game, 'Enemy')
    const ally = unit(game, 'Ally', 3, 2, { player: 1 })
    const buried = unit(game, 'Buried', 3, 2, { region: 'underground', burrowing: true })
    const immune = unit(game, 'Protected')
    protect(game, immune)
    const origin = unit(game, 'Origin', 2, 2)
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2 })).toBe(true)
    expect(enemy.damage).toBe(3)
    expect(ally.damage).toBe(3)
    expect(buried.damage).toBe(0)
    expect(immune.damage).toBe(0)
    expect(origin.damage).toBe(0)
  })

  it('can select an adjacent underground location without crossing the source’s region boundary', async () => {
    const game = setup('Combusting Busts')
    const surface = unit(game, 'Surface')
    const buried = unit(game, 'Buried', 3, 2, { region: 'underground', burrowing: true })
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2, targetRegion: 'underground' })).toBe(true)
    expect(buried.damage).toBe(3)
    expect(surface.damage).toBe(0)
  })

  it.each([{ x: 2, y: 2, region: 'surface' }, { x: 3, y: 1, region: 'surface' }, { x: 3, y: 2, region: 'underwater' }, { x: 3, y: 2, region: 'void' }])(
    'rejects non-adjacent or unavailable location $x,$y,$region without revealing', async destination => {
      const game = setup('Combusting Busts')
      water(game, 3, 2)
      expect(await activateTrapSite(game, 1, 2, 2, { targetX: destination.x, targetY: destination.y, targetRegion: destination.region as Region })).toBe(false)
      expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
    },
  )
})

describe('Springstem Meadow', () => {
  it('flings an immobile surface unit diagonally and keeps its carried artifacts attached exactly once', async () => {
    const game = setup('Springstem Meadow')
    const target = unit(game, 'Immobile bearer', 2, 2, { immobile: true })
    const art: Artifact = { id: 'tools', kind: 'Artifact', name: 'Wiccan Tools', player: 2, owner: 2, x: 2, y: 2, region: 'surface', carriedBy: target.id }
    game.artifacts.push(art); target.carrying.push(art.id); game.board[2][2].artifacts.push(art)
    expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id, destinationX: 3, destinationY: 1 })).toBe(true)
    expect({ x: target.x, y: target.y, region: target.region }).toEqual({ x: 3, y: 1, region: 'surface' })
    expect({ x: art.x, y: art.y, region: art.region, carriedBy: art.carriedBy }).toEqual({ x: 3, y: 1, region: 'surface', carriedBy: target.id })
    expect(target.carrying).toEqual([art.id])
    expect(game.artifacts.filter(other => other.id === art.id)).toHaveLength(1)
    expect(game.board[2][2].artifacts).not.toContain(art)
    expect(target.airborne).not.toBe(true)
  })

  it('can choose the current site, but cannot choose a unit below or away from the source or land in a void', async () => {
    const game = setup('Springstem Meadow')
    const source = unit(game, 'Source', 2, 2)
    const buried = unit(game, 'Buried', 2, 2, { region: 'underground', burrowing: true })
    const away = unit(game, 'Away', 3, 2)
    for (const target of [buried, away]) expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id, destinationX: 3, destinationY: 2 })).toBe(false)
    game.board[1][1].site = null
    expect(await activateTrapSite(game, 1, 2, 2, { targetId: source.id, destinationX: 1, destinationY: 1 })).toBe(false)
    expect(await activateTrapSite(game, 1, 2, 2, { targetId: source.id, destinationX: 2, destinationY: 2 })).toBe(true)
    expect(game.board[2][2].units.filter(other => other.id === source.id)).toHaveLength(1)
  })

  it('cannot affect a site-protected bearer', async () => {
    const game = setup('Springstem Meadow')
    const target = unit(game, 'Protected bearer', 2, 2)
    protect(game, target)
    expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id, destinationX: 3, destinationY: 2 })).toBe(false)
    expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
  })

  it('is blocked by Wall of Air for minions, not Avatars, and diagonals do not cross that border', async () => {
    for (const scenario of ['minion', 'avatar', 'diagonal']) {
      const game = setup('Springstem Meadow')
      wall(game, 'Wall of Air')
      if (scenario === 'avatar') moveAvatar(game, 2, 2, 2)
      const target = scenario === 'avatar' ? game.avatars[2] : unit(game, 'Flung minion', 2, 2)
      const y = scenario === 'diagonal' ? 1 : 2
      expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id, destinationX: 3, destinationY: y })).toBe(true)
      expect(target.x).toBe(scenario === 'minion' ? 2 : 3)
      expect(target.y).toBe(scenario === 'minion' ? 2 : y)
    }
  })

  it('flies over Brambles but still takes Wall of Fire damage, including an Avatar', async () => {
    for (const scenario of ['brambles', 'fire-minion', 'fire-avatar']) {
      const game = setup('Springstem Meadow')
      wall(game, scenario === 'brambles' ? 'Wall of Brambles' : 'Wall of Fire')
      if (scenario === 'fire-avatar') moveAvatar(game, 2, 2, 2)
      const target = scenario === 'fire-avatar' ? game.avatars[2] : unit(game, 'Flung minion', 2, 2)
      expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id, destinationX: 3, destinationY: 2 })).toBe(true)
      if (target.kind === 'Avatar') expect(target.life).toBe(17)
      else expect(target.damage).toBe(scenario === 'brambles' ? 0 : 3)
    }
  })

  it('does not grant Airborne on landing in Bottomless Pit', async () => {
    for (const airborne of [false, true]) {
      const game = setup('Springstem Meadow')
      const target = unit(game, 'Pit traveler', 2, 2, { airborne })
      game.board[2][3].site!.name = 'Bottomless Pit'
      expect(await activateTrapSite(game, 1, 2, 2, { targetId: target.id, destinationX: 3, destinationY: 2 })).toBe(true)
      expect(game.board[2][3].units.includes(target)).toBe(airborne)
      expect(game.cemetery[2].some(card => card.name === target.name)).toBe(!airborne)
      expect(target.airborne).toBe(airborne)
    }
  })
})

describe('Preview Trap CPU decisions', () => {
  it.each(NAMES)('uses %s when a favorable legal effect is available', async name => {
    const game = setup(name)
    ;(game as any)._cpuPlayerIds = [1]
    if (name === 'Springstem Meadow') {
      unit(game, 'Enemy to fling', 2, 2)
      game.board[2][3].site!.name = 'Bottomless Pit'
    } else if (name === 'Combusting Busts') {
      for (let i = 0; i < 3; i++) unit(game, `Enemy ${i}`, 3, 2, { power: 3, atk: 3, def: 3 })
    } else {
      unit(game, 'Enemy target', 3, 2, { immobile: name === 'Icicle Dome' })
    }
    expect(await cpuTryActivatedTactics(game, 1, AggroProfile)).toBe(true)
    expect(game.board[2][2].site!.trap!.faceDown).toBe(false)
  })

  it.each(NAMES)('keeps %s concealed rather than paying for no benefit or a site-protected target', async name => {
    for (const addProtectedTarget of [false, true]) {
      const game = setup(name)
      ;(game as any)._cpuPlayerIds = [1]
      if (addProtectedTarget) {
        const target = unit(game, 'Protected enemy', name === 'Springstem Meadow' ? 2 : 3, 2, { immobile: true })
        protect(game, target)
      }
      expect(await cpuTryActivatedTactics(game, 1, AggroProfile)).toBe(false)
      expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
    }
  })
})
