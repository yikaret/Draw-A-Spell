import type { MpSession, RemoteModalWire } from './mpTypes';

type Seat = 1 | 2;
type Authority = Pick<MpSession, 'role' | 'status' | 'localPid' | 'peerPid' | 'peerConnected'>;
type Turn = { turn: Seat; turnNumber: number };

/** Rendering or sending a hidden card requires the actual seat, never a
 * player ID supplied by the intent. A disconnected peer is not a local viewer. */
export function privateSpellbookRoute(session: Authority | null, viewer: Seat) {
  if (!session) return 'local';
  if (session.role !== 'host' || session.status !== 'inGame') return 'denied';
  if (session.localPid === viewer) return 'local';
  return session.peerPid === viewer && session.peerConnected ? 'peer' : 'denied';
}

export function acceptsPrivateSpellbookPreview(
  session: Authority | null,
  request: RemoteModalWire,
  live: Turn | null,
  controller: Seat | null,
): boolean {
  const card = request.privateSpellbookCard;
  if (!card) return true; // An unrelated modal keeps its existing rules.
  return !!live && session?.role === 'join' && session.status === 'inGame' && session.peerConnected &&
    (request.kind === 'alert' || request.kind === 'confirm') &&
    request.pid === session.localPid && request.pid === controller &&
    card.turnPid === live.turn && card.turnNumber === live.turnNumber &&
    typeof card.name === 'string' && card.name.length > 0 &&
    (card.image == null || typeof card.image === 'string');
}
