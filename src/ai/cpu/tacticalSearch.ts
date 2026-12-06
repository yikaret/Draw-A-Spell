/** Two acting-seat decisions followed by one pessimistic public reply.
 * This file contains no card rules. The bridge owns observation masking,
 * candidate ordering, isolated transitions, end-step eligibility and profile
 * evaluation. In particular, zero life is NOT a terminal outcome by itself. */
export type TacticalSide = 'self' | 'opponent';
export type TacticalOutcome = 'win' | 'loss' | 'draw' | null;
export interface TacticalModel<S, A> {
  actions(state: S, side: TacticalSide): readonly A[];
  step(state: S, action: A, side: TacticalSide): S | null;
  /** Advance from the self turn to the next public opponent decision. Must
   * return null for an unrepresentable/mandatory choice, not silently pass it. */
  handoff(state: S): S | null;
  /** Always from the original acting seat's perspective, even after handoff. */
  outcome(state: S): TacticalOutcome;
  evaluate(state: S): number;
  key(action: A): string;
  isPass(action: A): boolean;
  pass: A;
}
export interface TacticalLimits {
  /** Widths count distinct non-pass decisions. The stop line is always considered. */
  rootWidth: number;
  followWidth: number;
  replyWidth: number;
  /** Counts attempts, including rejected transitions, handoffs, and replies. */
  maxNodes: number;
}
export const DEFAULT_TACTICAL_LIMITS: Readonly<TacticalLimits> =
  { rootWidth: 6, followWidth: 2, replyWidth: 2, maxNodes: 80 };
export interface TacticalAssessment<A> { outcome: TacticalOutcome; score: number; reply: A | null }
export interface TacticalPlan<A> extends TacticalAssessment<A> {
  action: A;
  line: A[];
  /** Null if pass was unavailable, or an immediate win made a comparison unnecessary. */
  baseline: TacticalAssessment<A> | null;
  stats: { nodes: number; incomplete: number; truncated: boolean };
}

// Terminal evidence takes precedence over arbitrary profile scores. A board
// worth +500 is still worse than winning and better than a verified loss.
const tier = (outcome: TacticalOutcome) => outcome === 'win' ? 1 : outcome === 'loss' ? -1 : 0;
function compare<A>(a: TacticalAssessment<A>, b: TacticalAssessment<A>): number {
  return tier(a.outcome) - tier(b.outcome) || a.score - b.score;
}

/** Select the first action. Lines are diagnostics, never a queue of commands:
 * board state, defenses and public choices may change after every decision. */
export function chooseTacticalLine<S, A>(
  initial: S, model: TacticalModel<S, A>, limits: Partial<TacticalLimits> = {},
): TacticalPlan<A> | null {
  if (model.outcome(initial) !== null) return null;
  const bounded = (key: keyof TacticalLimits, max: number, min = 0) => {
    const n = limits[key] ?? DEFAULT_TACTICAL_LIMITS[key];
    return Math.max(min, Math.min(max, Math.floor(Number.isFinite(n) ? n : DEFAULT_TACTICAL_LIMITS[key])));
  };
  const rootWidth = bounded('rootWidth', 16);
  const followWidth = bounded('followWidth', 8);
  const replyWidth = bounded('replyWidth', 8, 1);
  const maxNodes = bounded('maxNodes', 256);
  const stats = { nodes: 0, incomplete: 0, truncated: false };
  const room = (n: number) => stats.nodes + n <= maxNodes;
  const advance = (s: S, a: A, side: TacticalSide) => {
    stats.nodes++;
    const next = model.step(s, a, side);
    if (next === null) stats.incomplete++;
    return next;
  };
  function candidates(s: S, side: TacticalSide, width: number): A[] {
    const out: A[] = [], seen = new Set<string>();
    for (const a of model.actions(s, side)) {
      if (model.isPass(a)) continue;
      const k = model.key(a);
      if (seen.has(k)) continue;
      if (out.length === width) {
        stats.truncated = true;
        break;
      }
      seen.add(k);
      out.push(a);
    }
    return out;
  }
  function assessment(s: S, reply: A | null = null): TacticalAssessment<A> {
    const outcome = model.outcome(s);
    // No score tie-break for duplicate terminal wins/losses: prefer the
    // shorter proven line. For draws, zero is neutral on the root score scale.
    return { outcome, score: outcome === null ? model.evaluate(s) : 0, reply };
  }
  type Choice = { line: A[]; value: TacticalAssessment<A> };
  let baseline: TacticalAssessment<A> | null = null;
  let best: Choice | null = null;
  function better(old: Choice | null, line: A[], value: TacticalAssessment<A> | null): Choice | null {
    if (value === null) return old;
    if (old === null) return { line, value };
    const advantage = compare(value, old.value);
    return advantage > 0 || (advantage === 0 && line.length < old.line.length) ? { line, value } : old;
  }
  const answer = (line: A[], v: TacticalAssessment<A>): TacticalPlan<A> => ({
    action: line[0], line, ...v, baseline, stats: { ...stats },
  });

  // All non-terminal leaves, including passing now, face the same horizon:
  // a real handoff, then the worse of standing pat and each advertised reply.
  // An unknown reply is not evidence of safety; only a witnessed opposing
  // win dominates an unknown. Never reward a failed transition with a score.
  function afterReply(s: S): TacticalAssessment<A> | null {
    if (model.outcome(s) !== null) return assessment(s);
    if (!room(1)) {
      stats.truncated = true;
      return null;
    }
    stats.nodes++;
    const next = model.handoff(s);
    if (next === null) {
      stats.incomplete++;
      return null;
    }
    let worst = assessment(next), unknown = false;
    if (worst.outcome !== null) return worst;
    for (const reply of candidates(next, 'opponent', replyWidth)) {
      if (!room(1)) {
        stats.truncated = true;
        return null;
      }
      const result = advance(next, reply, 'opponent');
      if (result === null) {
        unknown = true;
        continue;
      }
      const v = assessment(result, reply);
      if (compare(v, worst) < 0) worst = v;
      if (worst.outcome === 'loss') return worst;
    }
    return unknown ? null : worst;
  }
  // Cheap first scan: do not bury a known immediate win under a tempting
  // development move, and never count an unsearched result as a win.
  const live: { action: A; state: S; follow: A[] }[] = [];
  const roots = candidates(initial, 'self', rootWidth);
  for (const a of roots) {
    if (!room(1)) return null;
    const s = advance(initial, a, 'self');
    if (s === null) continue;
    if (model.outcome(s) === 'win') return answer([a], assessment(s));
    live.push({ action: a, state: s, follow: [] });
  }
  // An unsupported move is not a bad move. If no root can even be simulated,
  // let the live policy handle it rather than turning uncertainty into a pass.
  if (roots.length > 0 && live.length === 0) return null;
  // Reserve the same worst-case reply allowance for every root before choosing.
  // With an undersized budget, yield to the caller, not to the first path that
  // happened to fit milliseconds before a timeout.
  const nonterminal = live.filter(n => model.outcome(n.state) === null);
  if (!room((nonterminal.length + 1) * (1 + replyWidth))) return null;
  baseline = afterReply(initial);
  for (const n of live) best = better(best, [n.action], afterReply(n.state));
  if (followWidth) {
    for (const n of nonterminal) n.follow = candidates(n.state, 'self', followWidth);
  }
  // Round-robin keeps short budgets from giving only the first root a second ply.
  for (let i = 0; i < followWidth; i++) {
    const round = nonterminal.filter(n => i < n.follow.length);
    if (!room(round.length * (2 + replyWidth))) {
      stats.truncated = true;
      break;
    }
    for (const n of round) {
      const a = n.follow[i], s = advance(n.state, a, 'self');
      if (s !== null) best = better(best, [n.action, a], afterReply(s));
    }
  }
  // A pass is a valid choice when it beats a *compared* action, but is not a
  // substitute for every advertised non-pass line failing during resolution.
  if (roots.length > 0 && !best) return null;
  // Put pass last so ties leave the supplied preference order intact.
  best = better(best, [model.pass], baseline);
  return best && answer(best.line, best.value);
}
