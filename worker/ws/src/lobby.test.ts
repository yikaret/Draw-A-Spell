import { describe, expect, it } from 'vitest';
import { LobbyDO } from './index';

type WireMessage = Record<string, unknown> & { t: string };

function makeLobby() {
  const lobby = new LobbyDO(null as never, null as never);
  const handler = lobby as unknown as {
    onMessage(ws: WebSocket, evt: Pick<MessageEvent, 'data'>): void;
    onDisconnect(ws: WebSocket): void;
  };
  return {
    connect() {
      const messages: WireMessage[] = [];
      const socket = { send: (data: string) => messages.push(JSON.parse(data)) } as unknown as WebSocket;
      return {
        send: (t: string, data: Record<string, unknown> = {}) => handler.onMessage(socket, { data: JSON.stringify({ t, ...data }) }),
        disconnect: () => handler.onDisconnect(socket),
        received: (type: string) => messages.filter((message) => message.t === type),
        last: () => messages.at(-1),
      };
    },
    async listRooms() {
      const response = await lobby.fetch(new Request('https://lobby.test/rooms'));
      return (await response.json() as { rooms: Array<Record<string, unknown>> }).rooms;
    },
  };
}

describe('lobby room discovery', () => {
  it('keeps the Spellbook preview on the seated player relay, separate from spectators', () => {
    const lobby = makeLobby();
    const host = lobby.connect();
    const guest = lobby.connect();
    const viewer = lobby.connect();
    host.send('room:create', { room: 'PEEK', visibility: 'public' });
    guest.send('room:join', { room: 'PEEK' });
    host.send('match:start');
    viewer.send('room:spectate', { room: 'PEEK' });
    guest.send('intent', { intent: { type: 'spellbook:lookTop', turnNumber: 5 } });
    viewer.send('intent', { intent: { type: 'spellbook:lookTop', turnNumber: 5 } });
    expect(viewer.last()).toMatchObject({ t: 'err', e: 'read_only' });
    expect(host.received('intent')).toHaveLength(1);
    const req = {
      id: 'private-peek', pid: 2, kind: 'alert', title: 'Top of your Spellbook',
      privateSpellbookCard: { name: 'Guest-only face', image: '/assets/secret.webp', turnPid: 2, turnNumber: 5 },
    };
    host.send('modal:req', { req });
    host.send('spectator:sync', { game: { turn: 2, turnNumber: 5 } });
    expect(guest.received('modal:req')).toEqual([{ t: 'modal:req', room: 'PEEK', req }]);
    expect(viewer.received('modal:req')).toEqual([]);
    expect(JSON.stringify(viewer.received('spectator:sync'))).not.toContain('Guest-only face');
  });
  it('lists public waiting seats, then live games, without publishing player account IDs', async () => {
    const lobby = makeLobby();
    const host = lobby.connect();
    const guest = lobby.connect();
    host.send('room:create', { room: 'PUBLIC', visibility: 'public' });
    expect(host.last()).toMatchObject({ t: 'room:created', visibility: 'public', allowSpectators: true, resumeKey: expect.any(String) });
    host.send('setup', { setup: { avatarName: 'Sorcerer', handle: 'Host', userId: 'not-for-the-directory' } });
    expect(await lobby.listRooms()).toEqual([expect.objectContaining({
      room: 'PUBLIC', status: 'waiting', canJoin: true, canWatch: false,
      host: { avatarName: 'Sorcerer', handle: 'Host' },
    })]);

    guest.send('room:join', { room: 'PUBLIC', publicOnly: true });
    expect(guest.received('room:joined')).toEqual([
      expect.objectContaining({ visibility: 'public', allowSpectators: true, resumeKey: expect.any(String) }),
    ]);
    expect(await lobby.listRooms()).toEqual([]);

    host.send('match:start');
    expect(await lobby.listRooms()).toEqual([expect.objectContaining({
      room: 'PUBLIC', status: 'playing', canJoin: false, canWatch: true,
    })]);
  });

  it('uses invite-only defaults, allows code joins, and denies spectators unless explicitly allowed', async () => {
    const lobby = makeLobby();
    const host = lobby.connect();
    const guest = lobby.connect();
    const viewer = lobby.connect();
    host.send('room:create', { room: 'INVITE' });
    expect(host.last()).toEqual({ t: 'room:created', room: 'INVITE', seat: 'host', visibility: 'invite-only', allowSpectators: false });
    expect(await lobby.listRooms()).toEqual([]);

    guest.send('room:join', { room: 'INVITE', publicOnly: true });
    expect(guest.last()).toMatchObject({ t: 'err', e: 'room_not_found' });
    guest.send('room:join', { room: 'INVITE' });
    expect(guest.received('room:joined')).toHaveLength(1);
    host.send('match:start');
    expect(await lobby.listRooms()).toEqual([]);
    viewer.send('room:spectate', { room: 'INVITE' });
    expect(viewer.last()).toMatchObject({ t: 'err', e: 'spectating_disabled' });
    host.send('spectator:sync', { game: {} });
    expect(viewer.received('spectator:sync')).toHaveLength(0);

    const secondHost = lobby.connect();
    secondHost.send('room:create', { room: 'WATCHME', visibility: 'invite-only', allowSpectators: true });
    viewer.send('room:spectate', { room: 'WATCHME', publicOnly: true });
    expect(viewer.last()).toMatchObject({ t: 'err', e: 'room_not_found' });
    viewer.send('room:spectate', { room: 'WATCHME' });
    expect(viewer.last()).toMatchObject({ t: 'room:spectating' });
    expect(await lobby.listRooms()).toEqual([]);
  });

  it('reopens an unplayed public seat after the guest disconnects', async () => {
    const lobby = makeLobby();
    const host = lobby.connect();
    const firstGuest = lobby.connect();
    const nextGuest = lobby.connect();
    host.send('room:create', { room: 'OPENUP', visibility: 'public' });
    firstGuest.send('room:join', { room: 'OPENUP' });
    const firstKey = firstGuest.received('room:joined')[0]?.resumeKey;
    firstGuest.disconnect();
    expect(await lobby.listRooms()).toEqual([expect.objectContaining({ room: 'OPENUP', canJoin: true })]);
    nextGuest.send('room:join', { room: 'OPENUP', publicOnly: true });
    expect(nextGuest.received('room:joined')[0]?.resumeKey).not.toBe(firstKey);
    nextGuest.disconnect();
    const returningGuest = lobby.connect();
    returningGuest.send('room:join', { room: 'OPENUP', resumeKey: firstKey });
    expect(returningGuest.last()).toMatchObject({ t: 'err', e: 'seat_reserved' });
    expect(await lobby.listRooms()).toEqual([expect.objectContaining({ room: 'OPENUP', canJoin: true })]);
  });

  it('permits only the original players to claim disconnected public match seats', async () => {
    const lobby = makeLobby();
    const host = lobby.connect();
    const guest = lobby.connect();
    const outsider = lobby.connect();
    host.send('room:create', { room: 'RESUME', visibility: 'public', allowSpectators: false });
    const hostKey = host.last()?.resumeKey;
    guest.send('room:join', { room: 'RESUME' });
    const guestKey = guest.received('room:joined')[0]?.resumeKey;
    host.send('match:start');
    expect(await lobby.listRooms()).toEqual([expect.objectContaining({ room: 'RESUME', canWatch: false })]);

    guest.disconnect();
    expect(await lobby.listRooms()).toEqual([]);
    outsider.send('room:join', { room: 'RESUME', resumeKey: hostKey });
    expect(outsider.last()).toMatchObject({ t: 'err', e: 'seat_reserved' });
    host.disconnect();
    outsider.send('room:create', { room: 'RESUME', resumeKey: guestKey });
    expect(outsider.last()).toMatchObject({ t: 'err', e: 'seat_reserved' });

    const returningGuest = lobby.connect();
    const returningHost = lobby.connect();
    returningGuest.send('room:join', { room: 'RESUME', resumeKey: guestKey });
    expect(returningGuest.last()).toMatchObject({ t: 'room:joined', peers: 1, resumeKey: guestKey });
    returningHost.send('room:create', { room: 'RESUME', resumeKey: hostKey, visibility: 'invite-only', allowSpectators: true });
    expect(returningHost.received('room:created')).toEqual([
      expect.objectContaining({ visibility: 'public', allowSpectators: false, resumeKey: hostKey }),
    ]);
    expect(returningGuest.last()).toMatchObject({ t: 'peer:joined' });
    expect(await lobby.listRooms()).toEqual([expect.objectContaining({ room: 'RESUME', status: 'playing', canWatch: false })]);
  });

  it('relays rematch actions privately to players and closes a deliberately abandoned room', async () => {
    const lobby = makeLobby();
    const host = lobby.connect();
    const guest = lobby.connect();
    const viewer = lobby.connect();
    host.send('room:create', { room: 'REPLAY', visibility: 'public' });
    guest.send('room:join', { room: 'REPLAY', publicOnly: true });
    const guestKey = guest.received('room:joined')[0]?.resumeKey;
    host.send('match:start');
    viewer.send('room:spectate', { room: 'REPLAY', publicOnly: true });
    expect(viewer.last()).toMatchObject({ t: 'room:spectating' });

    guest.send('match:rematch', { action: 'offer' });
    expect(host.last()).toMatchObject({ t: 'match:rematch', action: 'offer' });
    expect(viewer.received('match:rematch')).toHaveLength(0);
    viewer.send('match:rematch', { action: 'accept' });
    expect(viewer.last()).toMatchObject({ t: 'err', e: 'read_only' });
    host.send('match:start');
    expect(guest.received('match:start')).toHaveLength(2);

    guest.send('match:left', { reason: 'newGame' });
    expect(host.last()).toMatchObject({ t: 'match:left', reason: 'newGame' });
    guest.disconnect();
    expect(await lobby.listRooms()).toEqual([]);
    const lateViewer = lobby.connect();
    lateViewer.send('room:spectate', { room: 'REPLAY' });
    expect(lateViewer.last()).toMatchObject({ t: 'err', e: 'spectating_disabled' });
    const lateGuest = lobby.connect();
    lateGuest.send('room:join', { room: 'REPLAY', resumeKey: guestKey });
    expect(lateGuest.last()).toMatchObject({ t: 'err', e: 'room_closed' });
  });
});
