import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { mapRowToCard, normalizePoolRows, withModalQueueForTest, type Card } from '../App';
import { AggroProfile, ControlProfile, RampProfile } from '../ai/profiles';
import { CHAMPIONSHIP_DECISION_POSITIONS, type DecisionPosition } from './decisionPositions';
import { reviewChampionshipDecision } from './decisionBench';

const raw=JSON.parse(readFileSync(new URL('../../public/cards.sorcery.pool.json',import.meta.url),'utf8'));
const pool=normalizePoolRows(raw).map(mapRowToCard).filter((c):c is Card=>c!==null);

// Use the same live dispatcher as a normal CPU match. The fixtures provide
// public goals, not an action script fed into the decision maker.
for(const position of CHAMPIONSHIP_DECISION_POSITIONS){
  describe(position.title,()=>{
    for(const profile of [AggroProfile,ControlProfile,RampProfile])it(profile.id,async()=>{
      const result=await withModalQueueForTest(req=>{throw new Error('Unexpected human prompt: '+req.title);},
        ()=>reviewChampionshipDecision(position,pool,profile));
      if(process.env.npm_lifecycle_event==='test:ai:championship')console.info(profile.id+': '+result.detail);
      expect(result.passed,result.detail+' '+JSON.stringify(result.choices)).toBe(true);
    });
  });
}

// A policy based on the actual threat should transfer to the opposite seat.
// Rotate both the realm and the scoring rubric; do not pass the rubric to
// the CPU. Also reverse the catalog's hand order to avoid an index-0 answer.
function fromOtherSeat(p:DecisionPosition):DecisionPosition {
  const tile=(t:number)=>21-t;
  const flip=(s:1|2)=>s===1?2:1;
  const b=p.board;
  return {...p,board:{...b,active:flip(b.active),avatars:{
    1:{...b.avatars[2],tile:tile(b.avatars[2].tile)},2:{...b.avatars[1],tile:tile(b.avatars[1].tile)},
  },sites:b.sites.map(s=>({...s,tile:tile(s.tile),owner:flip(s.owner)})),
    units:b.units.map(u=>({...u,tile:tile(u.tile),owner:flip(u.owner)})),
    hand:{atlas:[...b.hand.atlas].reverse(),spellbook:[...b.hand.spellbook].reverse()}},
    goal:p.goal.kind==='survive-reply'?{...p.goal,safeTiles:p.goal.safeTiles.map(tile)}:p.goal};
}
describe('same decisions from the other side of the table',()=>{
  for(const p of CHAMPIONSHIP_DECISION_POSITIONS)it(p.title,async()=>{
    const rotated=fromOtherSeat(p);
    for(const profile of [AggroProfile,ControlProfile,RampProfile]){
      const result=await withModalQueueForTest(req=>{throw new Error('Unexpected human prompt: '+req.title);},
        ()=>reviewChampionshipDecision(rotated,pool,profile));
      expect(result.passed,profile.id+': '+result.detail).toBe(true);
    }
  });
});
