import { describe, expect, it } from 'vitest'
import {
  TUTORIAL_STEPS,
  createTutorialCheckpoint,
  getTutorialRuntime,
  startGameForTest,
  tutorialAllowsTurnOpeningPrompt,
  tutorialChapterForStep,
  tutorialChapterStartStep,
  tutorialContextualHelp,
  tutorialNextStep,
  tutorialPreferredActionIndex,
  tutorialSetStep,
  tutorialStart,
  tutorialStepSupportsAutoplay,
  type Card,
} from './App'

const sorcererAvatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id,
  kind: 'Avatar',
  name: 'Sorcerer',
  element: 'Air',
  power: 1,
  life: 20,
  code: 'SORCERER',
})

const makeTutorialGame = () => startGameForTest({
  avatars: {
    1: { card: sorcererAvatar('tutorial-p1') },
    2: { card: sorcererAvatar('tutorial-p2') },
  },
  decks: {
    1: { atlas: [], spellbook: [] },
    2: { atlas: [], spellbook: [] },
  },
})

describe('tutorial learning flow', () => {
  it('groups repetitive enemy demonstrations into a shorter guided path', () => {
    expect(TUTORIAL_STEPS).toHaveLength(32)
    expect(TUTORIAL_STEPS).not.toContain('enemy_wasteland_8_site')
    expect(TUTORIAL_STEPS).not.toContain('enemy_stream_9_naiads')
    expect(TUTORIAL_STEPS).not.toContain('enemy_stream_14_pass')
    expect(TUTORIAL_STEPS).not.toContain('enemy_draw_spell')
    expect(TUTORIAL_STEPS).not.toContain('player_spellcaster_lesson')
    expect(TUTORIAL_STEPS[TUTORIAL_STEPS.length - 1]).toBe('complete')
  })

  it('organizes the journey into five learning chapters', () => {
    expect(tutorialChapterForStep('intro')).toMatchObject({ index: 1, total: 5, title: 'Foundations' })
    expect(tutorialChapterForStep('player_shoot_dromedary')).toMatchObject({ index: 3, title: 'Positioning & Regions' })
    expect(tutorialChapterForStep('player_cemetery_lesson')).toMatchObject({ index: 4, title: 'Combat & Recovery' })
    expect(tutorialChapterForStep('complete')).toMatchObject({ index: 5, title: 'Close the Duel' })
    expect(tutorialChapterStartStep('player_cast_huntress_13')).toBe('enemy_wasteland_8_vipers')
    expect(tutorialChapterStartStep('player_cemetery_lesson')).toBe('enemy_stream_14_corpse_attack')
  })

  it('walks the complete 32-step journey in order without gaps or loops', () => {
    const visited = [TUTORIAL_STEPS[0]]
    while (visited[visited.length - 1] !== 'complete') {
      visited.push(tutorialNextStep(visited[visited.length - 1]))
      expect(visited.length).toBeLessThanOrEqual(TUTORIAL_STEPS.length)
    }
    expect(visited).toEqual(TUTORIAL_STEPS)
  })

  it('saves exact progress while preserving start and chapter restart snapshots', () => {
    const game = makeTutorialGame()
    tutorialStart(game)
    const opening = createTutorialCheckpoint(game, null, 100)
    expect(opening).toMatchObject({
      savedAt: 100,
      step: 'intro',
      chapter: { index: 1, title: 'Foundations' },
    })

    tutorialSetStep(game, 'player_cast_snow_18')
    const sameChapter = createTutorialCheckpoint(game, opening, 200)
    expect(getTutorialRuntime(sameChapter!.progressGame)?.step).toBe('player_cast_snow_18')
    expect(getTutorialRuntime(sameChapter!.chapterGame)?.step).toBe('intro')
    expect(getTutorialRuntime(sameChapter!.startGame)?.step).toBe('intro')

    tutorialSetStep(game, 'enemy_wasteland_8_vipers')
    const nextChapter = createTutorialCheckpoint(game, sameChapter, 300)
    expect(nextChapter).toMatchObject({
      savedAt: 300,
      step: 'enemy_wasteland_8_vipers',
      chapter: { index: 2, title: 'Build Your Realm' },
    })
    expect(getTutorialRuntime(nextChapter!.chapterGame)?.step).toBe('enemy_wasteland_8_vipers')
    expect(getTutorialRuntime(nextChapter!.startGame)?.step).toBe('intro')
  })

  it('autoplays enemy demonstrations and explains locked controls contextually', () => {
    expect(tutorialStepSupportsAutoplay('enemy_wasteland_8_vipers')).toBe(true)
    expect(tutorialStepSupportsAutoplay('enemy_stream_14_corpse_attack')).toBe(true)
    expect(tutorialStepSupportsAutoplay('player_draw_zap')).toBe(false)

    const game = makeTutorialGame()
    tutorialStart(game)
    tutorialSetStep(game, 'player_draw_site')
    const runtime = getTutorialRuntime(game)!
    expect(tutorialContextualHelp(runtime)).toContain('Atlas draw')
    runtime.blockedMessage = 'Choose the highlighted Atlas pile.'
    expect(tutorialContextualHelp(runtime)).toBe('Choose the highlighted Atlas pile.')
  })

  it('only shows the turn-opening draw prompt during an instructed draw step', () => {
    expect(tutorialAllowsTurnOpeningPrompt(null)).toBe(true)
    expect(tutorialAllowsTurnOpeningPrompt({})).toBe(false)
    expect(tutorialAllowsTurnOpeningPrompt({ expectedDraw: 'atlas' })).toBe(true)
    expect(tutorialAllowsTurnOpeningPrompt({ expectedDraw: 'spells' })).toBe(true)
  })

  it('selects the tutorial-requested avatar ability instead of the first quick action', () => {
    const actions = [
      { label: 'Play Site (Tap)' },
      { label: 'Draw Site (Tap)' },
      { label: 'Avatar: Special' },
    ]
    expect(tutorialPreferredActionIndex(actions, ['^Avatar: Special$'])).toBe(2)
    expect(tutorialPreferredActionIndex(actions, ['^Play Site \\(Tap\\)$'])).toBe(0)
    expect(tutorialPreferredActionIndex(actions, [])).toBe(-1)
  })

  it('gates the opening prompt and unlocks the physical Cemetery pile for its lesson', () => {
    const game = makeTutorialGame()
    tutorialStart(game)

    expect(getTutorialRuntime(game)).toMatchObject({
      step: 'intro',
      lockBoard: true,
      expectedDraw: undefined,
    })

    tutorialSetStep(game, 'player_draw_opening')
    expect(getTutorialRuntime(game)).toMatchObject({
      expectedDraw: 'spells',
      lockBoard: true,
    })

    tutorialSetStep(game, 'player_cemetery_lesson')
    expect(getTutorialRuntime(game)).toMatchObject({
      lockBoard: false,
      canAdvanceManually: false,
      allowHud: ['cemetery'],
      flags: { cemeteryOpened: false },
    })
  })

  it('builds the grouped enemy setup in one teaching step', () => {
    const game = makeTutorialGame()
    tutorialStart(game)
    tutorialSetStep(game, 'enemy_wasteland_8_vipers')

    const x = game.avatars[1].x
    const cell = game.board[1][x]
    expect(cell.site).toMatchObject({ name: 'Wasteland', controller: 2, rubble: false })
    expect(cell.units.some((unit) => unit.name === 'Pit Vipers' && unit.player === 2)).toBe(true)
    expect(getTutorialRuntime(game)?.canAdvanceManually).toBe(true)
  })

  it('keeps every player action anchored to a current UI control', () => {
    const drawSteps = [
      ['player_draw_opening', 'spells'],
      ['player_draw_zap', 'spells'],
      ['player_draw_site_dark_tower', 'atlas'],
      ['player_draw_site', 'atlas'],
      ['player_draw_spell_after_enemy', 'spells'],
    ] as const
    for (const [step, expectedDraw] of drawSteps) {
      const game = makeTutorialGame()
      tutorialStart(game)
      tutorialSetStep(game, step)
      expect(getTutorialRuntime(game)?.expectedDraw, step).toBe(expectedDraw)
    }

    const handSteps = [
      'player_select_spire_hand',
      'player_cast_snow_18',
      'player_play_ruins_13',
      'player_cast_huntress_13',
      'player_play_dark_tower_12',
      'player_play_spire_lich_12',
      'player_play_ruins_17',
      'player_cast_boil_14',
    ] as const
    for (const step of handSteps) {
      const game = makeTutorialGame()
      tutorialStart(game)
      tutorialSetStep(game, step)
      const runtime = getTutorialRuntime(game)
      expect(runtime?.allowHud, step).toContain('hand')
      expect(runtime?.allowHandNames, step).not.toBe('any')
    }

    const endTurnSteps = [
      'player_pass_after_snow',
      'player_pass_hold_snow',
      'player_pass_to_enemy_corpse',
      'player_pass_after_lessons',
      'player_pass_to_endgame',
    ] as const
    for (const step of endTurnSteps) {
      const game = makeTutorialGame()
      tutorialStart(game)
      tutorialSetStep(game, step)
      expect(getTutorialRuntime(game)?.allowHud, step).toContain('endTurn')
    }

    const specialGame = makeTutorialGame()
    tutorialStart(specialGame)
    tutorialSetStep(specialGame, 'player_avatar_draw_boil')
    expect(getTutorialRuntime(specialGame)?.allowMenuActionRegex).toEqual(['^Avatar: Special$'])
  })
})
