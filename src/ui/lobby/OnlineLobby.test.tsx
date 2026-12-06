import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OnlineLobby } from './OnlineLobby';

const actions = {
  onCreate: () => {},
  onJoin: () => {},
  onJoinRoom: () => {},
  onWatch: () => {},
  onRefresh: () => {},
};

describe('OnlineLobby', () => {
  it('offers each match action once and does not show a dormant room', () => {
    const markup = renderToStaticMarkup(<OnlineLobby {...actions} rooms={[]} loading={false} />);

    expect(markup.match(/Create match/g)).toHaveLength(1);
    expect(markup.match(/Join with code/g)).toHaveLength(1);
    expect(markup).toContain('No public matches in progress.');
    expect(markup).not.toContain('Match setup');
  });

  it('does not claim the game list is empty while loading or after an error', () => {
    const loading = renderToStaticMarkup(<OnlineLobby {...actions} rooms={[]} loading />);
    const failed = renderToStaticMarkup(
      <OnlineLobby {...actions} rooms={[]} loading={false} error="Could not load active games." />,
    );

    expect(loading).toContain('Looking for public rooms…');
    expect(loading).toContain('disabled=""');
    expect(loading).not.toContain('No public matches');
    expect(failed).toContain('role="alert">Could not load active games.');
    expect(failed).not.toContain('No public matches');
  });

  it('uses the invite as the only join action when a room code is supplied', () => {
    const markup = renderToStaticMarkup(
      <OnlineLobby {...actions} rooms={[]} loading={false} joinLabel="Join room A7WK" />,
    );

    expect(markup.match(/Join room A7WK/g)).toHaveLength(1);
    expect(markup).not.toContain('Join with code');
  });

  it('keeps active room actions as the only primary action when shown', () => {
    const markup = renderToStaticMarkup(
      <OnlineLobby
        {...actions}
        rooms={[]}
        loading={false}
        currentRoom={<section><button className="lobby-btn is-primary">Start match</button></section>}
      />,
    );

    expect(markup.match(/is-primary/g)).toHaveLength(1);
    expect(markup.indexOf('Start match')).toBeLessThan(markup.indexOf('Create match'));
    expect(markup.indexOf('Start match')).toBeLessThan(markup.indexOf('Active games'));
  });

  it('names each watch action and shows the relevant room details', () => {
    const markup = renderToStaticMarkup(
      <OnlineLobby
        {...actions}
        loading={false}
        rooms={[{
          room: 'TEST123',
          status: 'playing',
          canJoin: false,
          canWatch: true,
          host: { handle: 'Rune', avatarName: 'Waveshaper' },
          join: { handle: 'Ember', avatarName: 'Flamecaller' },
          spectators: 2,
        }]}
      />,
    );

    expect(markup).toContain('aria-label="Watch Rune vs Ember"');
    expect(markup).toContain('Waveshaper / Flamecaller');
    expect(markup).toContain('2 watching');
    expect(markup).not.toContain('No public matches');
  });

  it('offers a direct join for an open seat without exposing the code in the markup', () => {
    const markup = renderToStaticMarkup(
      <OnlineLobby {...actions} loading={false} rooms={[{
        room: 'WAIT123', status: 'waiting', canJoin: true, canWatch: false,
        host: { handle: 'Rune', avatarName: 'Waveshaper' }, join: null, spectators: 0,
      }]} />,
    );
    expect(markup).toContain('aria-label="Join Rune&#x27;s room"');
    expect(markup).toContain('1 of 2 seats filled');
    expect(markup).not.toContain('WAIT123');
  });

  it('does not offer watch when the host opted out', () => {
    const markup = renderToStaticMarkup(
      <OnlineLobby {...actions} loading={false} rooms={[{
        room: 'PLAY123', status: 'playing', canJoin: false, canWatch: false,
        host: { handle: 'Rune' }, join: { handle: 'Ember' }, spectators: 0,
      }]} />,
    );
    expect(markup).not.toContain('aria-label="Watch');
    expect(markup).toContain('No spectators');
  });
});
