import { describe,expect,it } from 'vitest';
import { applyCpuActionToGame,cpuEngineMovesForUnit,cpuEngineRootActions,startGameForTest,toAiState,
  withModalQueueForTest,type Card,type Game,type PlayerId,type Token } from './App';
import { createSimpleRulesAdapter } from './ai/simpleRulesAdapter';
import type {Action} from './ai/types';

const site=(name:string):Extract<Card,{kind:'Site'}>=>({kind:'Site',id:name,name,elements:[]});
function board() {
  const avatar:Extract<Card,{kind:'Avatar'}>={kind:'Avatar',id:'s',name:'Sorcerer',life:20,power:1,element:'Earth',code:'SORCERER'};
  const g=startGameForTest({avatars:{1:{card:avatar},2:{card:avatar}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.turnNumber=3;
  return g;
}
function ground(g:Game,x:number,y:number,controller:PlayerId=1) {
  g.board[y][x].site={type:'Site',id:`s${x}${y}`,name:'Ground',elements:[],isWater:false,controller};
}
function unit(g:Game,id:string,x:number,y:number,opts:Partial<Token>={}) {
  const u:Token={id,kind:'Token',name:id,x,y,region:'surface',power:3,tapped:false,player:1,element:'Earth',carrying:[],...opts};
  g.board[y][x].units.push(u);return u;
}
const options=(g:Game)=>cpuEngineRootActions(g,1,[{type:'EndTurn'}]);
const playAt=(rows:Action[],cardId:string,x:number,y:number)=>rows.find(a=>a.type==='AvatarPlayOrDrawSite'&&a.siteCardId===cardId&&a.location?.x===x&&a.location.y===y);

describe('engine-backed CPU decisions',()=>{
  it('honors the opening square; later Cornerstone can use all isolated corners without offering them to ordinary sites',async()=>{
    const g=board();g.handAtlas[1]=[site('Cornerstone'),site('Field')];g.firstTurnSiteLock[1]=true;
    const {x,y}=g.avatars[1],opening=options(g);
    expect(opening).toHaveLength(2);expect(playAt(opening,'Field',x,y)).toBeTruthy();expect(playAt(opening,'Cornerstone',0,0)).toBeUndefined();
    await applyCpuActionToGame(g,playAt(opening,'Field',x,y)!,1);expect(g.board[y][x].site?.name).toBe('Field');expect(g.firstTurnSiteLock[1]).toBe(false);
    g.avatars[1].tapped=false;g.handAtlas[1].push(site('Next'));
    const legal=options(g);
    for(const [x,y] of [[0,0],[4,0],[0,3],[4,3]]) {
      expect(playAt(legal,'Cornerstone',x,y)).toBeTruthy();expect(playAt(legal,'Next',x,y)).toBeUndefined();
    }
    await applyCpuActionToGame(g,playAt(legal,'Cornerstone',0,0)!,1);expect(g.board[0][0].site?.name).toBe('Cornerstone');
  });
  it('ordinary sites can cross a connected Magellan edge, but not when Flat Realm Society closes it',()=>{
    const g=board();g.handAtlas[1]=[site('Field')];ground(g,0,1);
    const across=()=>playAt(options(g),'Field',4,1);
    expect(across()).toBeUndefined();
    g.artifacts.push({kind:'Artifact',id:'globe',name:'Magellan Globe',owner:2,player:2,x:1,y:1,region:'surface'});
    expect(across()).toBeTruthy();
    unit(g,'Flat Realm Society',2,2,{player:2});expect(across()).toBeUndefined();
  });
  it('respects compulsory void placement and does not plan over somebody else’s pending site choice',()=>{
    const g=board(),av=g.avatars[1];av.region='void';g.handAtlas[1]=[site('Cornerstone')];
    expect(options(g)).toEqual([{type:'AvatarPlayOrDrawSite',choice:'play',siteCardId:'Cornerstone',location:{x:av.x,y:av.y,region:'surface'}}]);
    (g as any)._pendingSiteMode={pid:2,cardId:'awaiting'};
    expect(options(g)).toEqual([]);expect((g as any)._pendingSiteMode.pid).toBe(2);
  });
  it('plays the selected compulsory site rather than silently taking the first one',async()=>{
    const g=board(),av=g.avatars[1];av.region='void';g.handAtlas[1]=[site('Cornerstone'),site('Field')];
    const picked=playAt(options(g),'Field',av.x,av.y)!;
    expect(await applyCpuActionToGame(g,picked,1)).toBe(true);
    expect(g.board[av.y][av.x].site?.name).toBe('Field');expect(g.handAtlas[1].map(c=>c.id)).toEqual(['Cornerstone']);
  });
  it('a reachable active Green Knight preempts unrelated actions; a silenced Knight does not',()=>{
    const g=board();ground(g,1,1);ground(g,2,1);unit(g,'Walker',1,1);
    const knight=unit(g,'The Green Knight',2,1,{player:2});
    const legal=options(g);expect(legal).toEqual([{type:'MoveAndAttack',unitId:'Walker',
      path:[{x:2,y:1,region:'surface'}],attack:{kind:'unit',unitId:knight.id}}]);
    Object.assign(knight,{_geometrySilenced:true});
    expect(options(g)).toContainEqual({type:'EndTurn'});
  });
  it('only offers reachable targets at the actual destination, not stealth, airborne or fresh non-Charge actors',()=>{
    const g=board();ground(g,0,1);ground(g,1,1);ground(g,2,1);
    const mover=unit(g,'Walker',0,1,{summonedThisTurn:true});
    unit(g,'Visible',1,1,{player:2});unit(g,'Hidden',1,1,{player:2,stealth:true});
    unit(g,'Bird',1,1,{player:2,airborne:true});unit(g,'Too far',2,1,{player:2});
    expect(cpuEngineMovesForUnit(g,1,mover)).toEqual([]);
    mover.charge=true;
    const legal=cpuEngineMovesForUnit(g,1,mover);
    expect(legal.flatMap(a=>a.attack?.kind==='unit'?[a.attack.unitId]:[])).toEqual(['Visible']);
    expect(legal.filter(a=>!a.attack).map(a=>a.path[0])).toContainEqual({x:1,y:1,region:'surface'});
    mover.tapped=true;expect(cpuEngineMovesForUnit(g,1,mover)).toEqual([]);
  });
  it('offers ordinary minion casts at occupied friendly sites and excludes unaffordable or off-threshold cards',async()=>{
    const g=board(),av=g.avatars[1];ground(g,av.x,av.y);
    const recruit:Extract<Card,{kind:'Unit'}>={id:'recruit',kind:'Unit',name:'Foot Soldier',element:'Earth',power:1,cost:1,threshold:{},spellcaster:undefined};
    g.handSpells[1]=[recruit,{...recruit,id:'expensive',cost:9},{...recruit,id:'off-color',threshold:{Water:2}}];
    const casts=options(g).filter(a=>a.type==='CastSpell');
    expect(casts).toEqual([{type:'CastSpell',casterId:av.id,cardId:'recruit',targets:[{kind:'location',location:{x:av.x,y:av.y,region:'surface'}}]}]);
    expect(await applyCpuActionToGame(g,casts[0],1)).toBe(true);
    expect(g.board[av.y][av.x].units.map(u=>u.name)).toContain('Foot Soldier');
  });
  it('a stationary avatar can declare the chosen foe, even with another enemy and site available',async()=>{
    const g=board(),av=g.avatars[1];ground(g,av.x,av.y,2);av.power=4;
    const target=unit(g,'Chosen target',av.x,av.y,{player:2,power:2,tapped:true});
    const other=unit(g,'Other',av.x,av.y,{player:2,power:1,tapped:true});
    const chosen=cpuEngineMovesForUnit(g,1,av).find(a=>a.attack?.kind==='unit'&&a.attack.unitId===target.id);
    expect(chosen).toBeDefined();
    await withModalQueueForTest(m=>{
      if (m.kind==='alert') m.resolve();else if(m.kind==='confirm')m.resolve(m.title.includes('Confirm Attack'));else m.resolve(null as never);
    },()=>applyCpuActionToGame(g,chosen!,1));
    expect(g.log).toEqual(expect.arrayContaining([expect.stringContaining('attacks Chosen target')]));
    expect(g.board[av.y][av.x].units.some(u=>u.id===other.id)).toBe(true);
  });
  it('simulates Death’s Door separately from death: previous-turn direct damage can win; siege and same-turn follow-ups cannot',()=>{
    const g=board(),av=g.avatars[1],foe=g.avatars[2];ground(g,foe.x,foe.y,2);
    const adapter=createSimpleRulesAdapter(), view=toAiState(g,1);
    const strike:Action={type:'MoveAndAttack',unitId:av.id,path:[{x:foe.x,y:foe.y,region:'surface'}],attack:{kind:'avatar',playerId:'2'}};
    view.players['2'].avatar.life=1;
    const first=adapter.simulate(view,strike);const victim=first.players['2'].avatar;
    expect(victim).toMatchObject({life:0,deathsDoor:true,deathProofThisTurn:true});expect(first.gameOver).toBeFalsy();
    expect(first.players['1'].avatar.tapped).toBe(true);first.players['1'].avatar.tapped=false;
    const protectedStrike=adapter.simulate(first,strike);expect(protectedStrike.gameOver).toBeFalsy();
    victim.deathProofThisTurn=false;
    expect(adapter.simulate(first,{...strike,attack:{kind:'site',siteId:g.board[foe.y][foe.x].site!.id}}).gameOver).toBeFalsy();
    expect(adapter.simulate(first,strike).gameOver?.winner).toBe('1');expect(view.players['2'].avatar.life).toBe(1);
  });
});
