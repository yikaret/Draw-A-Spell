import {
  applyCpuActionToGame, availableMana, cpuEngineMovesForUnit, endStartDraw, endTurnForTest, forcePlaceSite, gainMana, grantWard,
  handMagicHasCastMode, runStandardCpuDecision, spendMana, startGameForTest, summonUnitCardAt,
  threshold, wardCount, type Card, type Game, type PlayerId, type Site,
} from '../App';
import type { Profile } from '../ai/profiles';
import type { Action } from '../ai/types';
import type { DecisionPosition } from './decisionPositions';

const seats = [1, 2] as const;
const opponent = (p:PlayerId):PlayerId => p===1?2:1;
const tileOf = (g:Game,u:{x:number;y:number}) => 1+u.x+u.y*g.width;

/** Place pieces already in play. Never trigger a historical Genesis or give the
 * CPU a known opposing hand in lieu of an unknown one. Use real printed cards,
 * not a reduced-power copy of a named unit or a hand-written threshold. */
export function stageDecisionBoard(position:DecisionPosition, pool:readonly Card[], profile:Profile):Game {
  const b=position.board, pid=b.active;
  const card=<K extends Card['kind']>(name:string,kind:K,id:string):Extract<Card,{kind:K}>=>{
    const source=pool.find(c=>c.name===name && c.kind===kind);
    if(!source)throw new Error(`${position.id}: missing ${kind} “${name}”.`);
    return {...structuredClone(source),id} as Extract<Card,{kind:K}>;
  };
  const g=startGameForTest({avatars:{
    1:{card:card(b.avatars[1].name,'Avatar','av-card-1')},2:{card:card(b.avatars[2].name,'Avatar','av-card-2')},
  },decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  const coords=(t:number):[number,number]=>{
    if(!Number.isInteger(t)||t<1||t>g.width*g.height)throw new Error(`Invalid tile ${t}`);
    return [(t-1)%g.width,Math.floor((t-1)/g.width)];
  };
  g.turn=pid;g.turnNumber=b.turnNumber;g.phase='Main';
  Object.assign(g,{_opponentType:'cpu',_cpuPlayerIds:[1,2],_cpuProfileId:profile.id,_gmMode:{enabled:false,rulesActive:true}});
  // A real reply includes a mandatory draw. One neutral hidden site in the
  // opponent's Atlas prevents a fictitious deck-out; it isn't a known hand
  // card or an assumption about either finalist's actual deck order.
  const foe=opponent(pid);
  g.decks[foe].atlas=[card('Stream','Site','drill-unseen-reply-draw')];
  for(const s of b.sites){
    const [x,y]=coords(s.tile);
    forcePlaceSite(g,s.owner,x,y,card(s.name,'Site','site-'+s.tile),'Study',undefined,true);
    const site=g.board[y][x].site;
    if(!site)throw new Error(`Unable to stage tile ${s.tile}.`);
    site.id='drill-site-'+s.tile;
  }
  for(const p of seats){
    const a=g.avatars[p], spec=b.avatars[p];
    g.board[a.y][a.x].units=g.board[a.y][a.x].units.filter(u=>u!==a);
    const [x,y]=coords(spec.tile);
    Object.assign(a,{id:'drill-avatar-'+p,x,y,life:spec.life,deathsDoor:spec.life===0,tapped:false});
    g.protectedDD[p]=spec.protected??false;
    if(spec.ward)grantWard(a,spec.ward,g);
    g.board[y][x].units.push(a);
  }
  for(const u of b.units){
    const [x,y]=coords(u.tile), c=card(u.name,'Unit','card-'+u.id);
    const token=summonUnitCardAt(g,u.owner,c,x,y,'surface',{bypassPlacement:true,setupOnly:true});
    if(!token || (token.atk??token.power)!==u.power)throw new Error(`${position.id}: check the printed power of ${u.name}.`);
    Object.assign(token,{id:u.id,tapped:u.tapped});
  }
  g.handAtlas[pid]=b.hand.atlas.map((n,i)=>card(n,'Site','atlas-'+i));
  g.handSpells[pid]=b.hand.spellbook.map((n,i)=>card(n,'Spell','spell-'+i));
  const delta=b.mana-availableMana(g,pid);
  if(delta>0)gainMana(g,pid,delta,{silent:true});
  if(delta<0)spendMana(g,pid,-delta,{silent:true});
  g.log=[];
  return g;
}

export type DecisionReview = { passed:boolean; detail:string; choices:(Action|null)[] };

// Only call this on a fresh headless, quiet drill, never the running UI:
// real end-turn triggers may have prompts. This is a bounded public reply,
// not a claim that a finalist had no other card to play. Assemble and execute
// the actual attack after the pursuer has readied and the draw has resolved.
export async function pursuerCanFinishAfterPass(board:Game, pursuer:string):Promise<boolean> {
  const g=structuredClone(board), victim=g.turn;
  endTurnForTest(g);
  if(g.turn!==opponent(victim)||g.phase!=='Start'||g.winner)throw new Error('Expected a normal draw step.');
  endStartDraw(g,g.turn,'atlas');
  const u=g.board.flat().flatMap(c=>c.units).find(u=>u.id===pursuer);
  if((g as Game).phase!=='Main'||!u||u.player!==g.turn||u.tapped||g.winner||g.handAtlas[g.turn].length!==1)
    throw new Error('The authored reply did not reach Main after drawing.');
  const attack=cpuEngineMovesForUnit(g,u.player,u).find(a=>a.attack?.kind==='avatar'&&a.attack.playerId===String(victim));
  if(!attack)return false;
  return await applyCpuActionToGame(g,attack,u.player) && g.winner===u.player;
}

export async function reviewChampionshipDecision(pos:DecisionPosition,pool:readonly Card[],profile:Profile):Promise<DecisionReview>{
  const g=stageDecisionBoard(pos,pool,profile), pid=g.turn, foe=opponent(pid), goal=pos.goal;
  const choices:(Action|null)[]=[];
  const play=async()=>{
    const result=await runStandardCpuDecision(g,pid,profile);
    choices.push(result?.action??null);
    return result?.progressed??false;
  };
  const review=(passed:boolean,detail:string)=>({passed,detail,choices});
  switch(goal.kind){
    case 'unlock-threshold': {
      const spell=g.handSpells[pid].find(c=>c.name===goal.spell&&c.kind==='Spell');
      if(spell?.kind!=='Spell'||handMagicHasCastMode(g,pid,spell))throw new Error('The spell should start locked.');
      const held=new Set(g.handAtlas[pid].map(c=>c.id)), moved=await play();
      const site=g.board.flat().map(c=>c.site as (Site&{_srcCard?:Card})|null).find(s=>s?.controller===pid &&
        s._srcCard && held.has(s._srcCard.id) && !g.handAtlas[pid].some(c=>c.id===s._srcCard!.id));
      const unlocked=moved&&g.turn===pid&&!g.winner&&g.handSpells[pid].some(c=>c.id===spell.id)&&
        (threshold(g,pid)[goal.element]??0)>0&&handMagicHasCastMode(g,pid,spell);
      return review(!!site&&goal.compatibleSites.includes(site.name)&&unlocked,
        `${site?.name??'No site played'}; ${spell.name} ${unlocked?'is':'is not'} now castable.`);
    }
    case 'survive-reply': {
      if(!await pursuerCanFinishAfterPass(g,goal.threatId))throw new Error('Passing must lose to an actual Death Blow in this drill.');
      const moved=await play();
      const tile=tileOf(g,g.avatars[pid]);
      const safe=moved&&g.turn===pid&&!g.winner&&goal.safeTiles.includes(tile)&&!await pursuerCanFinishAfterPass(g,goal.threatId);
      return review(safe,`Avatar on tile ${tile}; ${safe?'out of reach':'escape not verified'}.`);
    }
    case 'finish-through-ward': {
      if(wardCount(g.avatars[foe])!==1 || g.protectedDD[foe]||!g.avatars[foe].deathsDoor)throw new Error('Expected one Ward on an exposed Death’s Door target.');
      await play();
      const broke=wardCount(g.avatars[foe])===0&&!g.winner&&g.turn===pid;
      if(broke)await play();
      const actors=choices.flatMap(a=>a?.type==='MoveAndAttack'&&a.attack?.kind==='avatar'&&a.attack.playerId===String(foe)?[a.unitId]:[]);
      return review(broke&&g.winner===pid&&new Set(actors).size===2&&actors.every(id=>goal.attackerIds.includes(id)),
        `Ward ${broke?'broken':'not broken'}; ${g.winner===pid?'second hit won':'no verified finish'}`+
        (actors.length?' ('+actors.map(id=>pos.board.units.find(u=>u.id===id)?.name??id).join(' → ')+').':'.'));
    }
  }
}
