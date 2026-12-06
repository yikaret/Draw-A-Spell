import { describe, expect, it, vi } from 'vitest'
import { AggroProfile } from './ai/profiles'
import {
  activateTrapSite, availableMana, cpuTryActivatedTactics, disarmTrapSite, forcePlaceSite,
  reactivateTrappersRestGenesis, spendMana, startGameForTest, trapActivationThresholdMet,
  type Artifact, type Card, type Game, type Token,
} from './App'

type SiteCard = Extract<Card, { kind: 'Site' }>
type TrapName = 'Sulfur Vents' | 'Supervolcano' | 'Bouldermaw'
const siteCard = (name: TrapName | "Trapper's Rest"): SiteCard => ({
  id: `card-${name}`, kind: 'Site', name,
  elements: name === 'Bouldermaw' || name === "Trapper's Rest" ? ['Earth'] : ['Fire'],
  rarity: name === 'Supervolcano' ? 'Unique' : name === 'Bouldermaw' ? 'Elite' : name === "Trapper's Rest" ? 'Exceptional' : 'Ordinary',
  text: name === 'Sulfur Vents' ? 'Trap (1) → Deal 1 damage to each adjacent minion.'
    : name === 'Supervolcano' ? '(F)(F)(F) Trap (7) → All minions on the surface take 20 damage.'
    : name === 'Bouldermaw' ? 'Trap (6) → Roll a Rolling Boulder in your collection from here.'
    : 'Genesis → You may reactivate an adjacent Trap for (1) less.',
})

function setup(name: TrapName = 'Sulfur Vents'): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER' })
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  })
  game.turn = 1; game.turnNumber = 3; game.phase = 'Main'; game.firstTurnSiteLock[1] = false
  ;(game as any)._cpuPlayerIds = []
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `land-${x}-${y}`, type: 'Site', name: 'Wasteland', controller: 1, elements: ['Fire'], isWater: false }
  }
  forcePlaceSite(game, 1, 2, 2, siteCard(name))
  return game
}

function minion(game: Game, id: string, x = 3, y = 2, patch: Partial<Token> = {}): Token {
  const token: Token = { id, kind: 'Token', name: id, element: 'Earth', player: 2, x, y,
    region: 'surface', power: 30, damage: 0, tapped: false, carrying: [], ...patch }
  ;(token as any)._srcCard = { id: `card-${id}`, kind: 'Unit', name: token.name, element: token.element,
    cost: 3, threshold: {}, power: token.power, spellcaster: undefined }
  game.board[y][x].units.push(token)
  return token
}

const addBoulder = (game: Game, id = 'real-boulder'): Extract<Card, { kind: 'ArtifactCard' }> => {
  const card: Extract<Card, { kind: 'ArtifactCard' }> = { id, kind: 'ArtifactCard', name: 'Rolling Boulder', cost: 2, element: 'Earth', image: '/boulder.png', text: 'An actual collection card.' }
  ;(game.decks[1].collection ??= []).push(card)
  return card
}

function rest(game: Game, x = 2, y = 1): void {
  game.board[y][x].site = { id: 'rest-site', type: 'Site', name: "Trapper's Rest", controller: 1, elements: ['Earth'], isWater: false, text: siteCard("Trapper's Rest").text }
}

function key(game: Game, token: Token): void {
  const artifact: Artifact = { id: `key-${token.id}`, kind: 'Artifact', name: 'Key to the City', owner: token.player, player: token.player,
    x: token.x, y: token.y, region: token.region, carriedBy: token.id }
  game.artifacts.push(artifact); token.carrying.push(artifact.id)
}

describe('Sulfur Vents', () => {
  it('damages adjacent minions on shared locations, including its own square and Stealth, not Avatars or diagonals', async () => {
    const game = setup()
    const here = minion(game, 'Here', 2, 2)
    const stealth = minion(game, 'Stealth', 3, 2, { stealth: true })
    const underground = minion(game, 'Buried', 2, 1, { region: 'underground', burrowing: true })
    const diagonal = minion(game, 'Diagonal', 3, 3)
    const submerged = minion(game, 'Submerged', 1, 2, { region: 'underwater', submerge: true })
    const protectedUnit = minion(game, 'Protected', 1, 2); key(game, protectedUnit)
    const mana = availableMana(game, 1)
    expect(await activateTrapSite(game, 1, 2, 2)).toBe(true)
    expect([here.damage, stealth.damage, underground.damage]).toEqual([1, 1, 1])
    expect([diagonal.damage, submerged.damage, protectedUnit.damage]).toEqual([0, 0, 0])
    expect(game.avatars[1].life).toBe(20); expect(game.avatars[2].life).toBe(20)
    expect(availableMana(game, 1)).toBe(mana - 1)
  })

  it('uses the flooded Trap’s underwater location and damages a multi-tile minion only once', async () => {
    const game = setup()
    const source = game.board[2][2].site!
    source.isWater = true; source.floodedByPid = 1
    game.board[2][3].site!.isWater = true; game.board[2][3].site!.floodedByPid = 1
    const below = minion(game, 'Underwater', 3, 2, { region: 'underwater', submerge: true })
    const buried = minion(game, 'Underground', 1, 2, { region: 'underground', burrowing: true })
    const multi = minion(game, 'Multi', 2, 2)
    game.board[2][3].units.push(multi)
    expect(await activateTrapSite(game, 1, 2, 2)).toBe(true)
    expect([below.damage, buried.damage, multi.damage]).toEqual([1, 0, 1])
  })
})

describe('Supervolcano', () => {
  it('requires three Fire threshold while concealed and does not confuse production with the printed requirement', async () => {
    const game = setup('Supervolcano')
    for (const cell of game.board.flat()) if (cell.site && !cell.site.trap) cell.site.elements = ['Air']
    const source = game.board[2][2].site!
    expect(source.text).toBe('')
    expect(source.elements).toEqual(['Fire'])
    expect(trapActivationThresholdMet(game, 1, source)).toBe(false)
    const mana = availableMana(game, 1)
    expect(await activateTrapSite(game, 1, 2, 2)).toBe(false)
    expect(availableMana(game, 1)).toBe(mana)
    game.board[0][0].site!.elements = ['Fire']; game.board[0][1].site!.elements = ['Fire']
    expect(trapActivationThresholdMet(game, 1, source)).toBe(true)
    expect(await activateTrapSite(game, 1, 2, 2)).toBe(true)
    expect(availableMana(game, 1)).toBe(mana - 7)
  })

  it('damages every surface minion once, not subsurface/void minions or Avatars, and honors site protection', async () => {
    const game = setup('Supervolcano')
    const near = minion(game, 'Near', 2, 2)
    const far = minion(game, 'Far', 0, 0)
    game.board[0][1].units.push(far)
    const below = minion(game, 'Below', 3, 2, { region: 'underground' })
    const beyond = minion(game, 'Beyond', 4, 3, { region: 'void', voidwalk: true })
    const immune = minion(game, 'Immune', 4, 0); key(game, immune)
    expect(await activateTrapSite(game, 1, 2, 2)).toBe(true)
    expect([near.damage, far.damage, below.damage, beyond.damage, immune.damage]).toEqual([20, 20, 0, 0, 0])
    expect(game.avatars[1].life).toBe(20); expect(game.avatars[2].life).toBe(20)
  })

  it('resolves the global damage simultaneously while Sir Gawain protects adjacent allies', async () => {
    const game = setup('Supervolcano')
    const gawain = minion(game, 'Gawain', 0, 0, { name: 'Sir Gawain', power: 3 })
    const protectedUnit = minion(game, 'Companion', 1, 0)
    expect(await activateTrapSite(game, 1, 2, 2)).toBe(true)
    expect(protectedUnit.damage).toBe(0)
    expect(game.cemetery[2].filter(card => card.name === gawain.name)).toHaveLength(1)
  })
})

describe('Bouldermaw', () => {
  it('moves one actual chosen collection card into the realm, preserves identity, and reuses Rolling Boulder damage', async () => {
    const game = setup('Bouldermaw')
    const retained = addBoulder(game, 'retained'); const chosen = addBoulder(game, 'chosen')
    const victim = minion(game, 'Victim')
    const mana = availableMana(game, 1)
    expect(await activateTrapSite(game, 1, 2, 2, { collectionCardId: chosen.id, direction: 'E', sourceRegion: 'surface' })).toBe(true)
    expect(game.decks[1].collection).toEqual([retained])
    const artifact = game.artifacts.find(entry => entry.id === chosen.id)!
    expect(artifact).toBeDefined(); expect((artifact as any)._srcCard).toBe(chosen)
    expect(artifact.x).toBe(4); expect(artifact.y).toBe(2); expect(artifact.image).toBe(chosen.image)
    expect(victim.damage).toBe(4)
    expect(game.board.flat().flatMap(cell => cell.artifacts).filter(entry => entry.id === chosen.id)).toHaveLength(1)
    expect(availableMana(game, 1)).toBe(mana - 6)
  })

  it.each(['card', 'direction'] as const)('canceling the %s choice costs nothing and preserves the card and hidden face', async stage => {
    const game = setup('Bouldermaw'); const card = addBoulder(game)
    const mana = availableMana(game, 1)
    const chooseOne = vi.fn(async () => stage === 'card' ? null : chooseOne.mock.calls.length === 1 ? card.id : null)
    expect(await activateTrapSite(game, 1, 2, 2, { chooseOne: chooseOne as any })).toBe(false)
    expect(availableMana(game, 1)).toBe(mana); expect(game.decks[1].collection).toContain(card)
    expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
    expect((game as any)._pendingTrapActivation).toBeUndefined()
  })

  it.each(['collection', 'mana', 'source', 'cost'] as const)('revalidates changed %s before paying or revealing', async change => {
    const game = setup('Bouldermaw'); const card = addBoulder(game)
    const chooseOne = vi.fn(async () => {
      if (change === 'collection') game.decks[1].collection = []
      if (change === 'mana') spendMana(game, 1, availableMana(game, 1))
      if (change === 'source') game.board[2][2].site!.id = 'replacement'
      if (change === 'cost') game.board[2][2].site!.trap!.cost = 99
      return { region: 'surface', dir: 'E' }
    })
    expect(await activateTrapSite(game, 1, 2, 2, { collectionCardId: card.id, chooseOne: chooseOne as any })).toBe(false)
    expect(game.artifacts.some(entry => entry.name === 'Rolling Boulder')).toBe(false)
    expect(game.board[2][2].site!.trap!.faceDown).toBe(true)
    expect((game as any)._manaTally?.spent[1] ?? 0).toBe(change === 'mana' ? 20 : 0)
  })

  it.each(['underground', 'underwater'] as const)('stops a %s boulder before a nonexistent location', async region => {
    const game = setup('Bouldermaw'); const card = addBoulder(game)
    if (region === 'underwater') {
      game.board[2][2].site!.isWater = true; game.board[2][2].site!.floodedByPid = 1
      game.board[2][3].site!.isWater = true; game.board[2][3].site!.floodedByPid = 1
    } else {
      game.board[2][4].site!.isWater = true; game.board[2][4].site!.floodedByPid = 1
    }
    const before = minion(game, 'Before', 3, 2, { region })
    const after = minion(game, 'After', 4, 2, { region })
    expect(await activateTrapSite(game, 1, 2, 2, { collectionCardId: card.id, sourceRegion: region, direction: 'E' })).toBe(true)
    expect(game.artifacts.find(entry => entry.id === card.id)!.x).toBe(3)
    expect(before.damage).toBe(4); expect(after.damage).toBe(0)
  })

  it('refuses a void start, missing collection card, or insufficient combined Bureau tax', async () => {
    const game = setup('Bouldermaw'); const card = addBoulder(game)
    expect(await activateTrapSite(game, 1, 2, 2, { collectionCardId: card.id, sourceRegion: 'void', direction: 'E' })).toBe(false)
    expect(await activateTrapSite(game, 1, 2, 2, { collectionCardId: 'missing', sourceRegion: 'surface', direction: 'E' })).toBe(false)
    game.board[0][0].site!.name = 'Bureau of Occult Control'; game.board[0][0].site!.controller = 2
    spendMana(game, 1, availableMana(game, 1) - 7)
    expect(await activateTrapSite(game, 1, 2, 2, { collectionCardId: card.id, sourceRegion: 'surface', direction: 'E' })).toBe(false)
    expect(availableMana(game, 1)).toBe(7)
    expect(game.decks[1].collection).toContain(card)
  })

  it('commits both Bureau tax and Trap cost together after valid choices', async () => {
    const game = setup('Bouldermaw'); const card = addBoulder(game)
    game.board[0][0].site!.name = 'Bureau of Occult Control'; game.board[0][0].site!.controller = 2
    spendMana(game, 1, availableMana(game, 1) - 8)
    expect(await activateTrapSite(game, 1, 2, 2, { collectionCardId: card.id, sourceRegion: 'surface', direction: 'E' })).toBe(true)
    expect(availableMana(game, 1)).toBe(0)
  })
})

describe("Trapper's Rest Genesis", () => {
  it('reactivates a revealed enemy Trap for one less, even out of turn, with the Genesis player controlling the effect', async () => {
    const game = setup(); disarmTrapSite(game, 2, 2); rest(game)
    game.board[2][2].site!.controller = 2; game.turn = 2
    const target = minion(game, 'Target')
    const mana = availableMana(game, 1)
    expect(await reactivateTrappersRestGenesis(game, 1, 2, 1, { targetX: 2, targetY: 2 })).toBe(true)
    expect(target.damage).toBe(1); expect(availableMana(game, 1)).toBe(mana)
    expect(game.board[2][2].site!.controller).toBe(2)
    expect((game as any)._pendingTrapActivation).toBeUndefined()
    expect(await activateTrapSite(game, 1, 2, 2, { reactivate: true })).toBe(false)
  })

  it('has no forgeable public discount and reactivation never flips the Trap back down', async () => {
    const game = setup(); disarmTrapSite(game, 2, 2)
    const mana = availableMana(game, 1)
    expect(await activateTrapSite(game, 1, 2, 2, { reactivate: true, costDiscount: 999 } as any)).toBe(true)
    expect(availableMana(game, 1)).toBe(mana - 1)
    expect(game.board[2][2].site!.trap!.faceDown).toBe(false)
  })

  it('checks a reactivated Supervolcano affinity against the effect controller, not the Trap owner', async () => {
    const game = setup('Supervolcano'); disarmTrapSite(game, 2, 2); rest(game)
    game.board[2][2].site!.controller = 2
    const victim = minion(game, 'Enemy', 3, 2)
    const mana = availableMana(game, 1)
    expect(await reactivateTrappersRestGenesis(game, 1, 2, 1, { targetX: 2, targetY: 2 })).toBe(true)
    expect(victim.damage).toBe(20)
    expect(availableMana(game, 1)).toBe(mana - 6)
  })

  it.each(['cancel', 'source', 'target', 'turn', 'silence'] as const)('revalidates a %s before using the Genesis discount', async change => {
    const game = setup(); disarmTrapSite(game, 2, 2); rest(game)
    const target = minion(game, 'Target')
    const mana = availableMana(game, 1)
    const chooseOne = vi.fn(async () => {
      if (change === 'cancel') return null
      if (change === 'source') game.board[1][2].site!.id = 'changed'
      if (change === 'target') game.board[2][2].site!.id = 'changed'
      if (change === 'turn') game.turn = 2
      if (change === 'silence') (game as any)._leadworksSilence = [{ x: 2, y: 1, expiresOnPid: 2 }]
      return { x: 2, y: 2 }
    })
    expect(await reactivateTrappersRestGenesis(game, 1, 2, 1, { chooseOne: chooseOne as any })).toBe(false)
    expect(target.damage).toBe(0)
    if (change !== 'turn') expect(availableMana(game, 1)).toBe(mana)
    expect((game as any)._manaTally?.spent[1] ?? 0).toBe(0)
    expect((game as any)._pendingTrapActivation).toBeUndefined()
  })

  it('requires an actual unsuppressed Rest and a revealed adjacent Trap', async () => {
    const game = setup(); rest(game)
    expect(await reactivateTrappersRestGenesis(game, 1, 2, 1, { targetX: 2, targetY: 2 })).toBe(false)
    expect(await activateTrapSite(game, 1, 2, 2, { reactivate: true })).toBe(false)
    disarmTrapSite(game, 2, 2)
    expect(await reactivateTrappersRestGenesis(game, 1, 0, 0, { targetX: 2, targetY: 2 })).toBe(false)
    game.board[1][2].site!.name = 'Ordinary Valley'
    expect(await reactivateTrappersRestGenesis(game, 1, 2, 1, { targetX: 2, targetY: 2 })).toBe(false)
  })

  it('dispatches its placement Genesis and lets AI decline harmful reactivation', async () => {
    const game = setup(); disarmTrapSite(game, 2, 2)
    const target = minion(game, 'Enemy', 3, 2, { power: 1 })
    ;(game as any)._cpuPlayerIds = [1]
    forcePlaceSite(game, 1, 2, 1, siteCard("Trapper's Rest"), 'Imperial Road')
    await Promise.resolve()
    expect(game.cemetery[2].some(card => card.name === target.name)).toBe(true)
    const friendly = setup(); disarmTrapSite(friendly, 2, 2); rest(friendly)
    minion(friendly, 'Only ally', 3, 2, { player: 1, power: 1 })
    ;(friendly as any)._cpuPlayerIds = [1]
    expect(await reactivateTrappersRestGenesis(friendly, 1, 2, 1)).toBe(false)
  })
})

describe('new Trap AI decisions', () => {
  it.each(['Sulfur Vents', 'Supervolcano', 'Bouldermaw'] as const)('uses %s for a favorable legal attack', async name => {
    const game = setup(name)
    ;(game as any)._cpuPlayerIds = [1]
    minion(game, 'Enemy', 3, 2, { power: 1 })
    if (name === 'Bouldermaw') addBoulder(game)
    expect(await cpuTryActivatedTactics(game, 1, AggroProfile)).toBe(true)
    expect(game.board[2][2].site!.trap!.faceDown).toBe(false)
  })
})
