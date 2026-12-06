import { useId, type ReactNode } from 'react';

type LobbySeat = {
  avatarName?: string | null;
  handle?: string | null;
  userId?: string | null;
};

type LobbyRoom = {
  room: string;
  status: 'waiting' | 'playing';
  canJoin: boolean;
  canWatch: boolean;
  spectators: number;
  host: LobbySeat | null;
  join: LobbySeat | null;
};

type OnlineLobbyProps = {
  rooms: readonly LobbyRoom[];
  loading: boolean;
  error?: string | null;
  currentRoom?: ReactNode;
  roomActionsDisabled?: boolean;
  joinLabel?: string;
  onRefresh: () => void;
  onCreate: () => void;
  onJoin: () => void;
  onJoinRoom: (room: string) => void;
  onWatch: (room: string) => void;
};

function seatName(seat: LobbySeat | null, fallback: string) {
  return seat?.handle?.trim() || seat?.userId?.trim() || fallback;
}

// MANUAL GUIDE: Online room list and Create/Join/Watch controls. This draws
// what it receives; App.tsx's Landing fetches rooms and supplies the actions.
export function OnlineLobby({
  rooms,
  loading,
  error,
  currentRoom,
  roomActionsDisabled = false,
  joinLabel = 'Join with code',
  onRefresh,
  onCreate,
  onJoin,
  onJoinRoom,
  onWatch,
}: OnlineLobbyProps) {
  const gamesHeadingId = useId();
  const openRooms = rooms.filter((room) => room.status === 'waiting');
  const activeGames = rooms.filter((room) => room.status === 'playing');
  const hasCurrentRoom = currentRoom != null && currentRoom !== false;

  return (
    <>
      {currentRoom}

      <section className="lobby-section" aria-label="Online match actions">
        <div className="lobby-toolbar lobby-match-actions">
          <button
            type="button"
            className={hasCurrentRoom ? 'lobby-btn' : 'lobby-btn is-primary'}
            onClick={onCreate}
            disabled={roomActionsDisabled}
          >
            Create match
          </button>
          <button type="button" className="lobby-btn" onClick={onJoin} disabled={roomActionsDisabled}>
            {joinLabel}
          </button>
        </div>
      </section>

      <section className="lobby-section" aria-labelledby={gamesHeadingId}>
        <header className="lobby-section-header">
          <h2 id={gamesHeadingId}>
            Public rooms
            {rooms.length > 0 && (
              <span className="lobby-count">
                {rooms.length}
              </span>
            )}
          </h2>
          <button type="button" className="lobby-btn is-subtle" onClick={onRefresh} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </header>

        {error && <p className="lobby-notice" role="alert">{error}</p>}
        <div aria-busy={loading}>
          {loading && !rooms.length ? <p className="lobby-empty" role="status">Looking for public rooms…</p> : null}
          {(!loading || rooms.length > 0) && (!error || rooms.length > 0) && [
            { title: 'Open seats', entries: openRooms, empty: 'No open seats. Create a public room to find an opponent.' },
            { title: 'Active games', entries: activeGames, empty: 'No public matches in progress.' },
          ].map(({ title, entries, empty }) => (
            <section className="lobby-directory-group" key={title}>
            <h3>{title}</h3>
            {entries.length ? (
            <ul className="lobby-list">
              {entries.map((entry) => {
                const host = seatName(entry.host, 'Host');
                const guest = seatName(entry.join, 'Guest');
                const waiting = entry.status === 'waiting';
                const avatars = [entry.host?.avatarName, entry.join?.avatarName]
                  .map((name) => name?.trim())
                  .filter(Boolean)
                  .join(' / ');
                return (
                  <li key={entry.room} className="lobby-room-row">
                    <div className="lobby-room-copy">
                      <strong className="lobby-room-matchup">{waiting ? host : `${host} vs ${guest}`}</strong>
                      <span className="lobby-muted">
                        {[avatars, waiting ? '1 of 2 seats filled' : entry.spectators > 0 ? `${entry.spectators} watching` : 'In progress'].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    {(entry.canJoin || entry.canWatch) ? <button
                      type="button"
                      className="lobby-btn is-subtle"
                      aria-label={waiting ? `Join ${host}'s room` : `Watch ${host} vs ${guest}`}
                      onClick={() => waiting ? onJoinRoom(entry.room) : onWatch(entry.room)}
                      disabled={roomActionsDisabled}
                    >
                      {waiting ? 'Join' : 'Watch'}
                    </button> : <span className="lobby-muted">{waiting ? 'Unavailable' : 'No spectators'}</span>}
                  </li>
                );
              })}
            </ul>
            ) : <p className="lobby-empty">{empty}</p>}
            </section>
          ))}
        </div>
      </section>
    </>
  );
}
