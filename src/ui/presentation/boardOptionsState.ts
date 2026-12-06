import type { Game } from '../../App'

type BoardVisit = Pick<Game, 'avatars' | 'turnNumber' | 'turn' | 'viewRegion'>

/** An explicit entity selection is local to this match, turn and realm view. */
export const boardOptionsVisit = (game: BoardVisit) =>
  `${game.avatars[1].id}:${game.avatars[2].id}:${game.turnNumber}:${game.turn}:${game.viewRegion}`

export function selectedBoardOptions<Selection extends { visit: string }>(game: BoardVisit, selection: Selection | null): Selection | null {
  return selection?.visit === boardOptionsVisit(game) ? selection : null
}

/** A focused entity or button handles its own activation; the tile handles
 * taps only in the area not covered by one of those controls. */
export function entityOwnsBoardTap<Control>(target: { closest(selector: string): Control | null }, cell: { contains(control: Control): boolean }): boolean {
  const control = target.closest('[data-board-interactive="true"], button')
  return control !== null && cell.contains(control)
}
