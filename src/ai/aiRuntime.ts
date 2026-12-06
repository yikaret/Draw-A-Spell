// src/aiRuntime.ts
import { BasicCPU, AggroProfile, RulesAdapter, GameState, PlayerID, Action, Profile } from './index';

export type CPUHandle = {
  id: PlayerID;
  takeOneAction: (state: GameState, legal?: Action[]) => { state: GameState; action: Action | null };
  chooseReaction: (state: GameState) => Action | null;
};

// MANUAL GUIDE: Construct one decision maker per AI seat. App.tsx controls
// turn pacing and applies the chosen action to the live game; the returned
// state here is only the result of the AI's simplified simulation.
export function createCPU(
  rules: RulesAdapter,
  myId: PlayerID = 'cpu-1',
  profile: Profile = AggroProfile,
): CPUHandle {
  const cpu = new BasicCPU(myId, rules, profile);

  return {
    id: myId,
    takeOneAction(state: GameState, legal?: Action[]) {
      // Advance exactly one decision/action (React-friendly; no while-loops here)
      if (state.gameOver || state.activePlayer !== myId || legal?.length === 0) return { state, action: null };
      const action = cpu.chooseNextAction(state, legal);
      const next = rules.simulate(state, action);
      return { state: next, action };
    },
    chooseReaction(state: GameState) {
      if (state.gameOver) return null;
      return cpu.chooseReaction(state);
    },
  };
}
