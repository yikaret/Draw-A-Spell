import { describe, expect, it } from 'vitest';
import { findAvatarQuestTravelPath, findAvatarQuestTravelPaths, type TravelTile, type TravelTileState } from './travel';

const tile = (x: number, y: number): TravelTile => ({ x, y });
const grid = (...rows: TravelTileState[][]) => ({ x, y }: TravelTile): TravelTileState => rows[y]?.[x] ?? 'blocked';

describe('Avatar’s Quest travel routing', () => {
  it.each(['hostile', 'unknown'] as const)('takes the revealed safe detour around a %s tile', obstacle => {
    const plan = findAvatarQuestTravelPath(tile(0, 0), tile(2, 0), grid(
      ['safe', obstacle, 'safe'],
      ['safe', 'safe', 'safe'],
    ));
    expect(plan).toEqual([tile(0, 1), tile(1, 1), tile(2, 1), tile(2, 0)]);
  });

  it.each(['hostile', 'unknown'] as const)('allows a %s final step after a safe approach', destination => {
    const plan = findAvatarQuestTravelPath(tile(0, 0), tile(2, 0), grid(['safe', 'safe', destination]));
    expect(plan).toEqual([tile(1, 0), tile(2, 0)]);
  });

  it('rejects an unreachable target when every route crosses a hostile or unknown tile', () => {
    const plan = findAvatarQuestTravelPath(tile(0, 0), tile(2, 0), grid(
      ['safe', 'hostile', 'safe'],
      ['safe', 'unknown', 'safe'],
    ));
    expect(plan).toBeNull();
  });

  it('finds all safe routes and still reaches a tile after first rejecting one incoming edge', () => {
    const plans = findAvatarQuestTravelPaths(tile(0, 0), grid(
      ['safe', 'safe', 'hostile'],
      ['safe', 'safe', 'blocked'],
    ), (from, to) => !(from.x === 0 && from.y === 0 && to.x === 1 && to.y === 0));

    expect(plans.get('0,0')).toEqual([]);
    expect(plans.get('1,0')).toEqual([tile(0, 1), tile(1, 1), tile(1, 0)]);
    expect(plans.get('2,0')).toEqual([tile(0, 1), tile(1, 1), tile(1, 0), tile(2, 0)]);
    expect(plans.has('2,1')).toBe(false);
  });
});
