// src/ai/profiles/index.ts
export interface ProfileDirectives {
  mustPlayOpeningSite?: boolean;
}

// MANUAL GUIDE: Tune Aggro, Control, or Ramp in the corresponding profile
// file. Weights are preferences; drawPolicy influences Atlas vs. Spellbook,
// and directives tell the AI which priorities override normal scoring.
export interface Profile {
  id: string;
  description: string;
  weights: Record<string, number>;
  drawPolicy: {
    earlyAtlasBiasTurns: number;
    preferAtlasIf: Partial<{
      missingThreshold: boolean;
      fewSitesInPlay: boolean;
    }>;
  };
  directives?: ProfileDirectives;
}
export { AggroProfile } from './AggroProfile';
export { ControlProfile } from './ControlProfile';
export { RampProfile } from './RampProfile';
