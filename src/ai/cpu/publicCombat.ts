import type { Artifact, Avatar, Game, PlayerId, Site, Unit } from '../../App';
import type { Action } from '../types';
import type { Profile } from '../profiles';
import { chooseTacticalLine } from './tacticalSearch';

type Move = Extract<Action,{type:'MoveAndAttack'}>;
type Dir = 'N'|'S'|'E'|'W';
export const shotPrefix = 'tactical-ranged:';
export function shotDirection(a:Action):Dir|null {
  if(a.type!=='ActivateAbility')return null;
  const m=/^tactical-ranged:([NSEW])$/.exec(a.abilityId);
  return m ? m[1] as Dir : null;
}
export interface CombatQueries {
  moves(g:Game,p:PlayerId,u:Unit):Move[];
  shot(g:Game,p:PlayerId,u:Unit,d:Dir):Unit|null;
  canShoot(g:Game,u:Unit):boolean;
  damage(g:Game,u:Unit,v:Unit):number;
  hp(g:Game,u:Unit):number;
  ward(g:Game,u:Unit):boolean;
  breakWard(u:Unit):boolean;
  defended(g:Game,attacker:Unit,target:Unit):boolean;
}
const seats=[1,2] as const;
const other=(p:PlayerId):PlayerId=>p===1?2:1;
const all=(g:Game)=>g.board.flatMap(row=>row.flatMap(cell=>cell.units));
const key=(a:Action)=>JSON.stringify(a);

// Copy only the value fields the public combat queries use. Never spread a
// realm object: even a visible unit or piece of gear can contain another hand,
// an archived physical card, or an adventure/scenario-specific private note.
function faceFields(source: object, keys: string): Record<string, string | boolean | number> {
  const out: Record<string, string | boolean | number> = {};
  const raw=source as Record<string,unknown>;
  for(const k of keys.split(' ')){
    const v=raw[k];
    if(typeof v==='string'||typeof v==='boolean'||typeof v==='number')out[k]=v;
  }
  return out;
}
const strings=(v:unknown):string[]=>Array.isArray(v)?v.filter((item):item is string=>typeof item==='string'):[];
const unitFields='id name kind element power atk def damage life tapped player x y region deathsDoor inactive avatarCode rarity airborne burrowing submerge voidwalk movementPlus immobile ranged stealth lethal charge spellcaster summonedThisTurn interactedThisTurn skipUntapOnce _ward';
function publicUnit(u:Unit,gear:Artifact[]):Unit{
  const face=u as Unit & {subTypes?:string[]; _srcCard?:{subTypes?:string[]}};
  return {...faceFields(u,unitFields),carrying:gear.filter(a=>a.carriedBy===u.id).map(a=>a.id),
    subTypes:strings(face.subTypes?.length?face.subTypes:face._srcCard?.subTypes)} as unknown as Unit;
}
function publicSite(s:Site):Site{
  const floods=Object.values(s.avatarFloodSources??{}).filter(pid=>pid===1||pid===2);
  return {...faceFields(s,'id type name isWater rubble justPlaced enteredTurn bedrock domeShielded edgeOfWorld rarity _ward'),
    controller:s.controller,elements:[...s.elements],floodedByPid:s.floodedByPid,
    avatarFloodSources:floods.length?Object.fromEntries(floods.map((pid,i)=>[`flood/${i}`,pid])):undefined} as Site;
}

// There are no draws, hidden choice outcomes, or reactive windows in this
// deliberately bounded forecast. References are rebuilt by public realm ID,
// even when a saved/imported game contains separate copies of the Avatar.
function forecastBoard(g:Game):Game {
  const empty=()=>({1:[],2:[]});
  const artifacts=g.artifacts.map(a=>({...faceFields(a,'id name kind x y region cost rarity isAutomaton isMonument'),
    player:a.player,owner:a.owner,carriedBy:a.carriedBy,subTypes:strings(a.subTypes)}) as Artifact);
  const gear=new Map(artifacts.map(a=>[a.id,a]));
  const avatars={1:publicUnit(g.avatars[1],artifacts) as Avatar,2:publicUnit(g.avatars[2],artifacts) as Avatar};
  const board=g.board.map(row=>row.map(c=>({site:c.site?publicSite(c.site):null,auraIds:[],
    units:c.units.map(u=>u.kind==='Avatar'?avatars[u.player]:publicUnit(u,artifacts)),
    artifacts:c.artifacts.flatMap(a=>gear.get(a.id)??[])})));
  return {board,avatars,artifacts,auras:[],width:g.width,height:g.height,turn:g.turn,phase:'Main',turnNumber:g.turnNumber,
    mana:{1:g.mana[1],2:g.mana[2]},protectedDD:{1:g.protectedDD[1],2:g.protectedDD[2]},
    firstTurnSiteLock:{1:g.firstTurnSiteLock[1],2:g.firstTurnSiteLock[2]},
    decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}},handAtlas:empty(),handSpells:empty(),
    cemetery:empty(),banished:empty(),deadFirePower:{1:0,2:0},unitsDiedThisTurn:empty(),spellsCastThisTurn:empty(),
    fireballMode:{1:false,2:false},mulliganAllowed:{1:false,2:false},mulliganUsed:{1:false,2:false},
    log:[],winner:null,queue:[],viewRegion:'surface'};
}

// These audited examples have only vanilla, mobility, Ranged, Charge,
// Spellcaster or Ward text. Do not infer vanilla from an absent card record.
// Nonstandard named triggers (even without keywords) stay in the live engine.
const plainMinions=new Set([
  'Amazon Warriors','Autumn Unicorn','Belmotte Longbowmen','Bosk Troll','Brown Bears','Cave Trolls',
  'Cloud Spirit','Coral-Reef Kelpie','Croll Morlocks','Dirium Fomorians','Gibbous Nightgaunts',
  'Highland Clansmen','Holy Warrior','Muck Lampreys','Muirid Fomorians','Nommo Monitor','Ophanim',
  'Paladins of Bazia','Palliburrie Bats','Petrosian Cavalry','Plumed Pegasus','Raal Dromedary',
  'Ravenous Werewolf','Sea Witch','Sherwood Huntress','Snallygaster','Swan Maidens','Swamp Buffalo',
  'Ten-tonne Slug','Wild Fanatic','Wyvern',
]);
const supportedText=(t:string)=>!t.trim()||t.trim().split(/[,;\n.]+/).every(s=>
  /^(?:|airborne|charge|burrowing|submerge|voidwalk|movement\s*\+\s*\d+|ranged(?:\s+\d+)?|ward|spellcaster)$/i.test(s.trim()));
const quietSites=/^(Rubble|Cornerstone|Humble Village|Rustic Village|Simple Village|Common Village|Blessed Village|Vantage Hills|Elder Ruins|Lone Tower|Gothic Tower|Dark Tower|Arid Desert|Red Desert|Remote Desert|Steppe|Bedrock|Crossroads|Valley|Spire|Wasteland|Stream)$/i;
const stateful=/^_(?:tempSilenc|tempDisabled|witchCurse|onslaught|smolderingHollowEffect|strikeFirstThisTurn|worldFlooded|courtesan|extraTurn|skipTurn|enduring|sudden|paradox|vaultsOfZul|criticalStrike|blizzard|vengeful|earthquake)/i;
const status=/^_(?:constrict|frost|gift|enduring|bodyguard|sleep|wardPower|riding|polymorph|imposter|cannotAttack|shield|divine|prevent|invuln|silenc|disable|shrink|critical|dungeon|tempPower|timedUnit|geometrySilenced|externalAbilityGrant|onslaught|forceField|planarGate|locked|blunderbore|pendragon|dreamQuest|waveshaperPrevious|waterLayer|voidSite|allMinionTypes|brandedEvil|extraSubTypes)/i;
function hasEffect(o:object,match:RegExp):boolean{
  return Object.keys(o).some(k=>{
    if(!match.test(k))return false;
    const v=(o as Record<string,unknown>)[k];
    return Array.isArray(v)?v.length>0:!!v;
  });
}
// Phase one models quiet, face-up combat. A special reaction, a bodyguard,
// a trap or an unmodelled persistent modifier must be left to the regular AI.
// Use an allow-list rather than accidentally treating a newly released card
// as vanilla. Engine target and movement queries still run on every branch.
function quietCombat(g:Game):boolean {
  if(hasEffect(g,stateful)||g.auras.length||g.artifacts.some(a=>a.name!=='Peacemaker Arbalest'||a.isAutomaton||hasEffect(a,status)))return false;
  if(!seats.every(p=>/^(Magician|Sorcerer|Waveshaper|Flamecaller|Geomancer|Ironclad|Avatar of (Earth|Water|Fire|Air))$/i.test(g.avatars[p].name)))return false;
  for(const row of g.board)for(const cell of row){
    if(cell.site && (cell.site.trap||cell.site.floodplainTemp||cell.site.mirrorProfile||hasEffect(cell.site,status)||!quietSites.test(cell.site.name)))return false;
    for(const u of cell.units){
      if(u.kind!=='Avatar'){
        if(u.size2x2||u.carriedBy||u.deathriteText||u.movesFreely||u.lethal)return false;
        if(!/^(Foot Soldiers?|Foot Knight|Elite Warrior|Ogre Goons|Apprentice Wizard|Skeleton|Archer|Ranged Archer)$/i.test(u.name)){
          const src=(u as Unit & {_srcCard?:{text?:string}})._srcCard;
          if(!plainMinions.has(u.name)||!supportedText(src?.text??''))return false;
        }
      }
      // Temporary effects that change damage, control, or untapping fall out
      // of this small model rather than being mistaken for an open finish.
      if(hasEffect(u,status)||hasEffect(u,/^(?:strikeFirst|hasLance)$/))return false;
    }
  }
  return true;
}

// A blow flag means a credible finishing hit on this PUBLIC forecast, never
// a declared game winner. Only App's real combat resolution can declare one.
type Frame={board:Game; blows:number};
const bit=(p:PlayerId)=>1<<(p-1);
export function planPublicCombat(g:Game,me:PlayerId,profile:Profile,legal:readonly Action[],q:CombatQueries):Action|null {
  const them=other(me);
  if(g.turn!==me||g.phase!=='Main'||g.winner||g.resolving||g.pendingDeathBlows||
    g.pendingRandomDiscards||g._adventure?.enabled||g.firstTurnSiteLock[me]||g.firstTurnSiteLock[them]||
    (g.avatars[me].life>4&&g.avatars[them].life>4)||!quietCombat(g))return null;
  const initial:Frame={board:forecastBoard(g),blows:0}, allowed=new Set(legal.map(key));
  // Target choice on a crowded square uses the same profile as execution.
  Object.assign(initial.board,{_cpuProfileId:profile.id});
  // Stop if the engine only permits a mandatory non-combat decision.
  if(!legal.some(a=>a.type==='EndTurn'))return null;
  const nextTurns=new WeakMap<Frame,Frame>(), options=new WeakMap<Frame,Action[]>();
  function handoff(frame:Frame):Frame{
    const cached=nextTurns.get(frame);if(cached)return cached;
    const b=structuredClone(frame.board);b.turn=them;b.turnNumber++;
    for(const p of seats)b.protectedDD[p]=false;
    for(const u of all(b)){
      // Both sides heal marked damage after end-phase effects in a normal
      // match. Only the incoming seat readies; a skipped untap is still real.
      if(u.kind!=='Avatar')u.damage=0;
      if(u.player!==them)continue;
      if(u.kind==='Avatar'||!u.skipUntapOnce)u.tapped=false;
      if(u.kind!=='Avatar')u.summonedThisTurn=false;
    }
    const next={board:b,blows:frame.blows};nextTurns.set(frame,next);return next;
  }
  function openBlow(b:Game,attacker:Unit,target:Avatar):boolean{
    return !!target.deathsDoor&&target.life===0&&!b.protectedDD[target.player]&&!q.ward(b,target)
      && q.damage(b,attacker,target)>(target.name==='Ironclad'?2:0);
  }
  function candidates(frame:Frame,p:PlayerId):Action[]{
    if(frame.blows)return [];
    const cached=options.get(frame);if(cached)return cached;
    const b=frame.board,pieces=new Map(all(b).map(u=>[u.id,u])),enemy=b.avatars[other(p)];
    const finishes:Action[]=[],attacks:Action[]=[],removals:Action[]=[],escapes:Action[]=[];
    // Don't spend the search budget on generic trades. Look for visible
    // attackers with an actual finishing reply if we pass, including tapped
    // pieces that will ready. No opposing hand or draw is used.
    let threats:Set<string>|undefined;
    function canThreatenNextTurn(id:string):boolean{
      if(p!==me||!b.avatars[me].deathsDoor)return false;
      if(!threats){
        const next=handoff(frame),replyBoard=next.board,ready=new Map(all(replyBoard).map(u=>[u.id,u]));
        threats=new Set<string>();
        for(const reply of candidates(next,them)){
          const id=reply.type==='MoveAndAttack'?reply.unitId:reply.type==='ActivateAbility'?reply.sourceId:null;
          const striker=id?ready.get(id):null;
          if(striker?.kind==='Token'&&openBlow(replyBoard,striker,replyBoard.avatars[me]))threats.add(striker.id);
        }
      }
      return threats.has(id);
    }
    for(const u of pieces.values()){
      if(u.player!==p)continue;
      if(q.canShoot(b,u))for(const d of ['N','S','E','W'] as const){
        const t=q.shot(b,p,u,d);
        if(t?.kind==='Avatar'&&t.player!==p){
          const a:Action={type:'ActivateAbility',sourceId:u.id,abilityId:shotPrefix+d,targets:[{kind:'avatar',playerId:String(t.player)}]};
          if(frame!==initial||allowed.has(key(a)))(openBlow(b,u,enemy)?finishes:attacks).push(a);
          break; // Same Avatar can be at the origin for several directions.
        }
      }
      for(const a of q.moves(b,p,u)){
        if(frame===initial && !allowed.has(key(a)))continue;
        if(a.attack?.kind==='avatar'&&!q.defended(b,u,enemy))(openBlow(b,u,enemy)?finishes:attacks).push(a);
        else if(a.attack?.kind==='unit'&&canThreatenNextTurn(a.attack.unitId)){
          const target=pieces.get(a.attack.unitId);
          if(target?.kind==='Token'&&!q.defended(b,u,target))removals.push(a);
        }
        else if(!a.attack && u.kind==='Avatar' && p===me && u.life<=4)escapes.push(a);
      }
    }
    const result=[...finishes,...removals,...escapes,...attacks];options.set(frame,result);return result;
  }
  function step(frame:Frame,a:Action,p:PlayerId):Frame|null {
    if(a.type!=='MoveAndAttack'&&a.type!=='ActivateAbility')return null;
    const b=structuredClone(frame.board),id=a.type==='MoveAndAttack'?a.unitId:a.sourceId;
    const u=all(b).find(u=>u.id===id);
    if(!u||u.tapped||u.player!==p)return null;
    const f={board:b,blows:frame.blows};
    if(a.type==='MoveAndAttack'){
      const dest=a.path[a.path.length-1];
      if(!dest)return null;
      b.board[u.y][u.x].units=b.board[u.y][u.x].units.filter(v=>v.id!==id);
      Object.assign(u,dest);b.board[u.y][u.x].units.push(u);
    }
    u.tapped=true;
    if(a.type==='MoveAndAttack'&&!a.attack)return f;
    const intent=a.type==='MoveAndAttack'?a.attack:undefined;
    const target=intent?.kind==='unit'?all(b).find(v=>v.id===intent.unitId):b.avatars[other(p)];
    if(!target||target.player===p)return null;
    function packet(v:Unit,amount:number){
      if(amount<=0)return;
      if(q.ward(b,v)&&q.breakWard(v))return;
      if(v.kind==='Avatar'){
        if(v.name==='Ironclad')amount-=2;
        if(amount<=0 || b.protectedDD[v.player])return;
        if(v.life<=0&&v.deathsDoor){f.blows|=bit(v.player);return;}
        v.life=Math.max(0,v.life-amount);
        if(v.life===0){v.deathsDoor=true;b.protectedDD[v.player]=true;}
      }else{
        const remove=amount>=q.hp(b,v);v.damage=(v.damage??0)+amount;
        if(remove){
          const cell=b.board[v.y][v.x];cell.units=cell.units.filter(x=>x.id!==v.id);
          for(const art of b.artifacts)if(art.carriedBy===v.id){
            delete art.carriedBy;Object.assign(art,{x:v.x,y:v.y,region:v.region});
            for(const row of b.board)for(const c of row)c.artifacts=c.artifacts.filter(a=>a.id!==art.id);
            cell.artifacts.push(art);
          }
        }
      }
    }
    const hit=q.damage(b,u,target),counter=q.damage(b,target,u);
    packet(target,hit);
    if(a.type==='MoveAndAttack')packet(u,counter);
    return f;
  }
  const assess=(f:Frame)=>{
    const b=f.board;
    const material=(p:PlayerId)=>all(b).filter(u=>u.kind!=='Avatar'&&u.player===p).length;
    return ((f.blows&bit(them)?1:0)-(f.blows&bit(me)?1:0))*1000+
      (b.avatars[me].life-b.avatars[them].life)*(1+(profile.weights.protectAvatar??0))+
      (material(me)-material(them))*(profile.weights.killValue??1)+
      (Number(q.ward(b,b.avatars[me]))-Number(q.ward(b,b.avatars[them])));
  };
  const result=chooseTacticalLine<Frame,Action>(initial,{
    actions:(f,s)=>candidates(f,s==='self'?me:them),
    step:(f,a,s)=>step(f,a,s==='self'?me:them),
    handoff,
    // No speculative state is a verified terminal. Scoring keeps the distinction.
    outcome:()=>null,evaluate:assess,key,isPass:a=>a.type==='EndTurn',pass:{type:'EndTurn'},
  });
  // The regular profile still chooses ordinary development and trades. This
  // pass takes priority only to find a finish or avoid a credible losing reply.
  return result && result.action.type!=='EndTurn' && result.baseline &&
    result.score-result.baseline.score>400 ? result.action:null;
}
