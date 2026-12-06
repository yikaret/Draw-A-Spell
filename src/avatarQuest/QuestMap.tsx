import { useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { TravelTile } from './travel';
import styles from './QuestMap.module.css';

export type QuestMapTile = TravelTile & {
  number: number;
  name: string;
  state: 'unexplored' | 'site' | 'void' | 'hostile';
};

export type QuestMapView = {
  columns: number;
  tiles: QuestMapTile[];
  avatar: TravelTile;
  routes: ReadonlyMap<string, TravelTile[]>;
  travelBlocked: string | null;
};

export type QuestMapMarker = TravelTile & {
  id: string;
  label: string;
  kind: 'quest' | 'merchant';
};

const keyOf = ({ x, y }: TravelTile) => `${x},${y}`;
const markerKinds = ['quest', 'merchant'] as const;
const markerNames = { quest: 'Quest lead', merchant: 'Traveling merchant' };
const tileDirections: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

export function QuestMap({ view, objective, markers = [], onTravel }: {
  view: QuestMapView;
  objective?: TravelTile & { title: string };
  markers?: readonly QuestMapMarker[];
  onTravel: (destination: TravelTile) => Promise<boolean>;
}) {
  const id = useId();
  const [picked, setPicked] = useState<TravelTile | null>(null);
  const [traveling, setTraveling] = useState(false);
  const [travelFailed, setTravelFailed] = useState(false);
  const travelLock = useRef(false);
  const avatarKey = keyOf(view.avatar);
  const objectiveKey = objective && keyOf(objective);
  const tilesByKey = new Map(view.tiles.map(tile => [keyOf(tile), tile]));
  const requestedKey = keyOf(picked ?? objective ?? view.avatar);
  const selectedKey = tilesByKey.has(requestedKey) ? requestedKey : avatarKey;
  const selected = tilesByKey.get(selectedKey);
  const route = view.routes.get(selectedKey);
  const routeTiles = new Set(route?.map(keyOf));
  const mapMarkers = new Map<string, QuestMapMarker[]>();
  const presentKinds = new Set<QuestMapMarker['kind']>();
  for (const marker of markers) {
    const key = keyOf(marker);
    const tile = tilesByKey.get(key);
    if (!tile) continue;
    const label = tile.state === 'unexplored' ? markerNames[marker.kind] : marker.label;
    const atTile = mapMarkers.get(key) ?? [];
    if (!atTile.some(pin => pin.kind === marker.kind && pin.label === label)) {
      atTile.push({ ...marker, label });
      mapMarkers.set(key, atTile);
    }
    presentKinds.add(marker.kind);
  }
  const selectedMarkers = mapMarkers.get(selectedKey) ?? [];
  const selectedObjective = selectedKey === objectiveKey && objective &&
    !selectedMarkers.some(marker => marker.label === objective.title) ? objective.title : null;

  function canSelectTile(tile: QuestMapTile) {
    const key = keyOf(tile);
    return !traveling && (tile.state !== 'unexplored' || key === objectiveKey || key === avatarKey || mapMarkers.has(key));
  }

  function selectTile(tile: QuestMapTile) {
    setPicked(tile);
    setTravelFailed(false);
  }

  function moveTileSelection(event: KeyboardEvent<HTMLButtonElement>, from: QuestMapTile) {
    const direction = tileDirections[event.key];
    if (!direction) return;
    event.preventDefault();
    const [dx, dy] = direction;
    const step = dx || dy * view.columns;
    for (let next = view.tiles.indexOf(from) + step; next >= 0 && next < view.tiles.length; next += step) {
      const tile = view.tiles[next];
      if (!canSelectTile(tile)) continue;
      selectTile(tile);
      event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-tile="${keyOf(tile)}"]`)?.focus();
      return;
    }
  }

  async function travel() {
    if (!selected || !route?.length || travelLock.current) return;
    travelLock.current = true;
    setTraveling(true);
    setTravelFailed(false);
    try {
      if (!await onTravel(selected)) setTravelFailed(true);
    } catch {
      setTravelFailed(true);
    } finally {
      setTraveling(false);
      travelLock.current = false;
    }
  }

  const notice = view.travelBlocked ?? (selectedKey === avatarKey
    ? (view.routes.size ? 'Select a reachable site to preview the route and travel time.' : 'Close the map and choose Travel to explore nearby tiles.')
    : selected?.state === 'unexplored' ? 'Close the map and choose Travel. Select a highlighted tile to explore toward this location.'
    : selected?.state === 'hostile' ? 'Close the map and choose Travel, then select a highlighted tile to approach this encounter.'
    : selected?.state === 'void' ? 'There’s no site on this tile to travel to.'
    : route?.length ? null : 'There is no known safe route from your current tile.');

  return (
    <div className={styles.map}>
      <div id={`${id}-keyboard`} className={styles.screenReaderOnly}>
        Use Left and Right to move through tiles, or Up and Down to move by column. Press Tab for travel controls.
      </div>
      <div className={styles.grid} role="group" aria-label="Realm tiles" aria-describedby={`${id}-keyboard`}
        style={{ gridTemplateColumns: `repeat(${view.columns}, minmax(24px, 1fr))` }}>
        {view.tiles.map(tile => {
          const key = keyOf(tile);
          const isAvatar = key === avatarKey;
          const isObjective = key === objectiveKey;
          const isSelected = key === selectedKey;
          const reachable = !!view.routes.get(key)?.length;
          const atTile = mapMarkers.get(key) ?? [];
          const kinds = new Set(atTile.map(marker => marker.kind));
          const name = tile.state === 'unexplored' ? 'Unexplored' : tile.name;
          const label = [`Tile ${tile.number}`, name, isAvatar && 'your Avatar', isObjective && 'objective',
            tile.state === 'hostile' && 'hostile encounter', ...atTile.map(marker => marker.label), reachable && 'reachable'].filter(Boolean).join(', ');
          return (
            <button key={key} type="button" className={styles.tile} data-state={tile.state}
              data-tile={key} data-avatar={isAvatar} data-objective={isObjective} data-route={routeTiles.has(key)}
              data-reachable={reachable} disabled={!canSelectTile(tile)} autoFocus={isSelected} tabIndex={isSelected ? 0 : -1}
              aria-label={label} title={label} aria-pressed={isSelected}
              onClick={() => selectTile(tile)} onKeyDown={event => moveTileSelection(event, tile)}>
              {tile.number}
              {!!kinds.size && (
                <span className={styles.tileMarkers} aria-hidden="true">
                  {markerKinds.filter(kind => kinds.has(kind)).map(kind => <i key={kind} className={styles.marker} data-kind={kind} />)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className={styles.sidebar}>
        {selected && (
          <div className={styles.destination} aria-labelledby={id}>
            <div aria-live="polite" className={styles.destinationDetails}>
              <div className={styles.destinationTitle}>
                <strong id={id}>{selected.state === 'unexplored' ? 'Unexplored' : selected.name} · Tile {selected.number}</strong>
                {selectedKey === avatarKey && <span className={styles.currentLocation}>You are here</span>}
              </div>
              {(selectedObjective || !!selectedMarkers.length) && (
                <ul className={styles.destinationMarkers} aria-label="Map markers">
                  {selectedObjective && <li><i className={styles.objectiveDot} aria-hidden="true" /> {selectedObjective}</li>}
                  {selectedMarkers.map(marker => (
                    <li key={marker.id}><i className={styles.marker} data-kind={marker.kind} aria-hidden="true" /> {marker.label}</li>
                  ))}
                </ul>
              )}
              {notice && <div className={styles.notice}>{notice}</div>}
              {travelFailed && <div className={styles.notice}>Travel didn’t start. Try again or select another destination.</div>}
            </div>
            {!!route?.length && (
              <button className="btn" type="button" disabled={traveling} onClick={() => { void travel(); }}>
                {traveling ? 'Traveling…' : `Travel · ${route.length} ${route.length === 1 ? 'day' : 'days'}`}
              </button>
            )}
          </div>
        )}
        <div className={styles.legend} role="group" aria-label="Map key">
          <span><i className={styles.avatarDot} /> You</span>
          {!!view.routes.size && <span><i className={styles.reachableDot} /> Reachable site</span>}
          {view.tiles.some(tile => tile.state === 'hostile') && <span><i className={styles.hostileDot} /> Hostile encounter</span>}
          {objective && <span title={objective.title}><i className={styles.objectiveDot} /> Objective</span>}
          {markerKinds.filter(kind => presentKinds.has(kind)).map(kind => (
            <span key={kind}><i className={styles.marker} data-kind={kind} /> {markerNames[kind]}</span>
          ))}
          {!!route?.length && <span><i className={styles.routeDot} /> Selected route</span>}
        </div>
      </div>
    </div>
  );
}
