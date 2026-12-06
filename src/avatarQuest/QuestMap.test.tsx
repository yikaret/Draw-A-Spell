import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuestMap, type QuestMapView } from './QuestMap';

const view: QuestMapView = {
  columns: 2,
  tiles: [
    { x: 0, y: 0, number: 1, name: 'Humble Village', state: 'site' },
    { x: 1, y: 0, number: 2, name: 'Lighthouse', state: 'site' },
    { x: 0, y: 1, number: 3, name: 'Hidden Vault', state: 'unexplored' },
    { x: 1, y: 1, number: 4, name: 'Hidden Camp', state: 'unexplored' },
  ],
  avatar: { x: 0, y: 0 },
  routes: new Map([['1,0', [{ x: 1, y: 0 }]]]),
  travelBlocked: null,
};
const onTravel = async () => true;

describe('Avatar’s Quest map', () => {
  it('shows the quest and caravan on the same tile alongside its travel route', () => {
    const markup = renderToStaticMarkup(
      <QuestMap view={view} objective={{ x: 1, y: 0, title: 'Meet the keeper' }} onTravel={onTravel} markers={[
        { x: 1, y: 0, id: 'keeper', label: 'Black Sails', kind: 'quest' },
        { x: 1, y: 0, id: 'stock', label: 'Bluecap Caravan', kind: 'merchant' },
      ]} />,
    );

    expect(markup).toContain('Tile 2, Lighthouse, objective, Black Sails, Bluecap Caravan');
    expect(markup).toContain('aria-label="Map key"');
    expect(markup).toContain('aria-label="Map markers"');
    expect(markup).toContain(' Meet the keeper</li>');
    expect(markup).toContain('data-kind="quest"');
    expect(markup).toContain('data-kind="merchant"');
    expect(markup).toContain('Traveling merchant');
    expect(markup).toContain('Travel · 1 day');
  });

  it('keeps only marked unexplored tiles selectable and obscures their names and leads', () => {
    const markup = renderToStaticMarkup(
      <QuestMap view={view} onTravel={onTravel} markers={[
        { x: 0, y: 1, id: 'vault', label: 'Find the Hidden Vault', kind: 'quest' },
        { x: 8, y: 9, id: 'off-map', label: 'Off-map trader', kind: 'merchant' },
      ]} />,
    );

    const marked = markup.match(/<button[^>]*aria-label="Tile 3, Unexplored, Quest lead"[^>]*>/)?.[0];
    const unmarked = markup.match(/<button[^>]*aria-label="Tile 4, Unexplored"[^>]*>/)?.[0];
    expect(marked).toBeDefined();
    expect(marked).not.toContain('disabled');
    expect(unmarked).toContain('disabled');
    expect(markup).not.toContain('Hidden Vault');
    expect(markup).not.toContain('Hidden Camp');
    expect(markup).not.toContain('Traveling merchant');
  });

  it('marks reachable sites before route selection and keeps a single tab stop for the map', () => {
    const markup = renderToStaticMarkup(<QuestMap view={view} onTravel={onTravel} />);
    const current = markup.match(/<button[^>]*aria-label="Tile 1, Humble Village, your Avatar"[^>]*>/)?.[0];
    const reachable = markup.match(/<button[^>]*aria-label="Tile 2, Lighthouse, reachable"[^>]*>/)?.[0];

    expect(current).toContain('tabindex="0"');
    expect(current).toContain('aria-pressed="true"');
    expect(reachable).toContain('data-reachable="true"');
    expect(reachable).toContain('tabindex="-1"');
    expect(markup).toContain('You are here');
    expect(markup).toContain('Reachable site');
    expect(markup).not.toContain('Selected route');
  });

  it('points the player to the Travel control when an objective requires exploring or approaching a hostile tile', () => {
    const hostile = renderToStaticMarkup(<QuestMap view={{
      ...view, routes: new Map(), tiles: view.tiles.map(tile => tile.number === 2 ? { ...tile, state: 'hostile' } : tile),
    }} objective={{ x: 1, y: 0, title: 'Investigate the Lighthouse' }} onTravel={onTravel} />);
    const unexplored = renderToStaticMarkup(
      <QuestMap view={view} objective={{ x: 0, y: 1, title: 'Explore the next tile' }} onTravel={onTravel} />,
    );

    expect(hostile).toContain('Close the map and choose Travel, then select a highlighted tile to approach this encounter.');
    expect(hostile).not.toContain('Travel ·');
    expect(unexplored).toContain('Close the map and choose Travel. Select a highlighted tile to explore toward this location.');
    expect(unexplored).not.toContain('Travel ·');
  });

  it('explains why travel is unavailable instead of pointing to the hidden Travel control', () => {
    const markup = renderToStaticMarkup(<QuestMap view={{
      ...view, routes: new Map(), travelBlocked: 'Finish combat to travel from the map.',
    }} objective={{ x: 0, y: 1, title: 'Explore the next tile' }} onTravel={onTravel} />);

    expect(markup).toContain('Finish combat to travel from the map.');
    expect(markup).not.toContain('choose Travel');
  });
});
