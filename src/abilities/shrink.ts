export type ShrinkableUnit = {
  power?: number
  atk?: number
  def?: number
  _shrinkEffect?: ShrinkEffect
}

export type ShrinkEffect = {
  ownerPid: number
  restoreTurn: number
  originalPower?: number | null
  originalAtk?: number | null
  originalDef?: number | null
}

function rememberStat(effect: ShrinkEffect, unit: ShrinkableUnit, key: 'power' | 'atk' | 'def') {
  const effectKey = key === 'power' ? 'originalPower' : key === 'atk' ? 'originalAtk' : 'originalDef'
  if (effect[effectKey] !== undefined) return
  effect[effectKey] = typeof unit[key] === 'number' ? unit[key] : null
}

function restoreStat(unit: ShrinkableUnit, key: 'power' | 'atk' | 'def', value: number | null | undefined) {
  if (value === undefined) return
  if (value === null) delete unit[key]
  else unit[key] = value
}

/**
 * Sorcery has one base-power value. The game runtime stores that value in
 * split attack/defense fields, so Shrink must override every representation.
 */
export function applyShrinkEffect(unit: ShrinkableUnit, ownerPid: number, turnNumber: number): ShrinkEffect {
  const effect = unit._shrinkEffect ?? ({ ownerPid, restoreTurn: turnNumber + 2 } as ShrinkEffect)
  rememberStat(effect, unit, 'power')
  rememberStat(effect, unit, 'atk')
  rememberStat(effect, unit, 'def')
  effect.ownerPid = ownerPid
  effect.restoreTurn = turnNumber + 2
  unit._shrinkEffect = effect

  unit.power = 0
  if (typeof unit.atk === 'number') unit.atk = 0
  if (typeof unit.def === 'number') unit.def = 0
  return effect
}

export function restoreShrinkEffectForTurn(unit: ShrinkableUnit, ownerPid: number, turnNumber: number): boolean {
  const effect = unit._shrinkEffect
  if (!effect || effect.ownerPid !== ownerPid || turnNumber < effect.restoreTurn) return false

  restoreStat(unit, 'power', effect.originalPower)
  restoreStat(unit, 'atk', effect.originalAtk)
  restoreStat(unit, 'def', effect.originalDef)
  delete unit._shrinkEffect
  return true
}
