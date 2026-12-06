export type TravelTile = { x: number; y: number };
export type TravelTileState = 'safe' | 'hostile' | 'unknown' | 'blocked';

const ORTHOGONAL_STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const tileKey = ({ x, y }: TravelTile) => `${x},${y}`;

// The caller classifies tiles for the mover's region and marks out-of-bounds
// coordinates blocked. Each route excludes its starting tile and a hostile
// or unexplored tile can only end a route. The start maps to an empty route.
export function findAvatarQuestTravelPaths(
  start: TravelTile,
  getTile: (tile: TravelTile) => TravelTileState,
  canStep?: (from: TravelTile, to: TravelTile) => boolean,
): Map<string, TravelTile[]> {
  const routes = new Map<string, TravelTile[]>([[tileKey(start), []]]);
  const queue = [start];
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index];
    const currentRoute = routes.get(tileKey(current))!;
    for (const [dx, dy] of ORTHOGONAL_STEPS) {
      const tile = { x: current.x + dx, y: current.y + dy };
      const key = tileKey(tile);
      if (routes.has(key)) continue;
      const state = getTile(tile);
      if (state === 'blocked' || (canStep && !canStep(current, tile))) continue;
      routes.set(key, [...currentRoute, tile]);
      if (state === 'safe') queue.push(tile);
    }
  }
  return routes;
}

export function findAvatarQuestTravelPath(
  start: TravelTile,
  destination: TravelTile,
  getTile: (tile: TravelTile) => TravelTileState,
  canStep?: (from: TravelTile, to: TravelTile) => boolean,
): TravelTile[] | null {
  return findAvatarQuestTravelPaths(start, getTile, canStep).get(tileKey(destination)) ?? null;
}
