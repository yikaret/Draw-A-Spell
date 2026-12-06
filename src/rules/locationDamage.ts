export type LocationDamage = { dx: number; dy: number; damage: number };

export const MAJOR_EXPLOSION_DAMAGE_GRID: readonly LocationDamage[] = [
  { dx: -1, dy: -1, damage: 3 }, { dx: 0, dy: -1, damage: 5 }, { dx: 1, dy: -1, damage: 3 },
  { dx: -1, dy: 0, damage: 5 }, { dx: 0, dy: 0, damage: 7 }, { dx: 1, dy: 0, damage: 5 },
  { dx: -1, dy: 1, damage: 3 }, { dx: 0, dy: 1, damage: 5 }, { dx: 1, dy: 1, damage: 3 },
];

/** One grid event adds damage from each affected location a unit occupies. */
export function collectDamageGrid<T extends { id: string }>(
  grid: readonly LocationDamage[],
  occupantsAtOffset: (dx: number, dy: number) => readonly T[],
): Map<string, { unit: T; damage: number }> {
  const totals = new Map<string, { unit: T; damage: number }>();
  for (const { dx, dy, damage } of grid) {
    const seenHere = new Set<string>();
    for (const unit of occupantsAtOffset(dx, dy)) {
      if (seenHere.has(unit.id)) continue;
      seenHere.add(unit.id);
      const total = totals.get(unit.id);
      if (total) total.damage += damage;
      else totals.set(unit.id, { unit, damage });
    }
  }
  return totals;
}
