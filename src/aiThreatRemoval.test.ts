import {describe,expect,it} from 'vitest';
import {applyCpuActionToGame,cpuEngineRootActions,cpuUrgentCombatPlan,endTurnForTest,grantWard,startGameForTest,
  type Card,type Game,type PlayerId,type Token} from './App';
import {AggroProfile,ControlProfile,RampProfile} from './ai/profiles';

// Constructed open-information drill, not a recorded championship board.
// Belmotte on Vantage Hills has an unobstructed two-site shot when it readies.
const site=(g:Game,x:number,y:number,owner:PlayerId,name='Humble Village')=>{
  g.board[y][x].site={id:`site-${x}-${y}`,type:'Site',name,controller:owner,elements:[],isWater:false};
};
const unit=(g:Game,id:string,name:string,player:PlayerId,x:number,y:number,power:number):Token=>{
  const u:Token={id,name,kind:'Token',element:'Earth',region:'surface',player,x,y,power,
    tapped:false,damage:0,carrying:[]};
  g.board[y][x].units.push(u);return u;
};
function setup(){
  const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',code:'SORCERER',
    kind:'Avatar',element:'Earth',power:1,life:20});
  const g=startGameForTest({avatars:{1:{card:av('one')},2:{card:av('two')}},
    decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.turnNumber=7;g.turn=1;g.phase='Main';
  Object.assign(g,{_cpuPlayerIds:[1,2],_gmMode:{enabled:false,rulesActive:true}});
  g.firstTurnSiteLock={1:false,2:false};g.protectedDD={1:false,2:false};
  const friend=g.avatars[1],foe=g.avatars[2];
  Object.assign(friend,{life:0,deathsDoor:true,tapped:true});
  g.board[foe.y][foe.x].units=g.board[foe.y][foe.x].units.filter(u=>u.id!==foe.id);
  Object.assign(foe,{x:4,y:0});g.board[0][4].units.push(foe);
  site(g,friend.x,friend.y,1);site(g,4,0,2);site(g,2,2,1);
  site(g,2,1,2,'Vantage Hills');site(g,1,1,1);
  const bow=unit(g,'bow','Belmotte Longbowmen',2,2,1,3);
  Object.assign(bow,{tapped:true,ranged:1});
  const goons=unit(g,'goons','Ogre Goons',1,1,1,3);
  return {g,bow,goons};
}

describe('urgent public threat removal',()=>{
  it.each([AggroProfile,ControlProfile,RampProfile])('$id trades its Goons to remove the finishing archer',async profile=>{
    const {g,bow,goons}=setup();
    const afterPass=structuredClone(g);endTurnForTest(afterPass);
    expect(afterPass.turn).toBe(2);
    expect(afterPass.board[1][2].units.find(u=>u.id===bow.id)?.tapped).toBe(false);
    if(afterPass.phase==='Start')afterPass.phase='Main'; // no decks in this isolated drill
    const lethal=cpuUrgentCombatPlan(afterPass,2,profile);
    expect(lethal).toMatchObject({type:'ActivateAbility',sourceId:bow.id,abilityId:'tactical-ranged:S'});
    await applyCpuActionToGame(afterPass,lethal!,2);
    expect(afterPass.winner,'passing leaves an actual Death Blow').toBe(2);

    const choice=cpuUrgentCombatPlan(g,1,profile);
    expect(choice).toMatchObject({type:'MoveAndAttack',unitId:goons.id,attack:{kind:'unit',unitId:bow.id}});
    await applyCpuActionToGame(g,choice!,1);
    expect(g.board.flatMap(row=>row.flatMap(cell=>cell.units.map(u=>u.id)))).not.toContain(bow.id);
    expect(g.log.join(' ')).toMatch(/Belmotte Longbowmen is destroyed/);
    expect(g.winner).toBeNull();
  });
  it('does not promise removal through a defender, an unbroken Ward, or a Deathrite',()=>{
    const {g,bow}=setup();site(g,3,1,2);
    const guard=unit(g,'guard','Foot Soldier',2,3,1,1);
    expect(cpuUrgentCombatPlan(g,1,ControlProfile)).toBeNull();
    guard.tapped=true;grantWard(bow,1,g);
    expect(cpuUrgentCombatPlan(g,1,ControlProfile)).toBeNull();
    const complex=setup();complex.bow.deathriteText='Return to hand.';
    expect(cpuUrgentCombatPlan(complex.g,1,ControlProfile)).toBeNull();
  });
  it('respects restricted legal roots and ignores library order and hidden hand contents',()=>{
    const {g,bow}=setup(), first=cpuUrgentCombatPlan(g,1,RampProfile);
    expect(first).toMatchObject({type:'MoveAndAttack',attack:{kind:'unit',unitId:bow.id}});
    const secret=(name:string):Extract<Card,{kind:'Unit'}>=>({id:name,name,kind:'Unit',element:'Earth',rarity:'Ordinary',
      cost:0,power:9,threshold:{},spellcaster:undefined});
    g.handSpells[2]=[secret('private-hand')];g.decks[2].spellbook=[secret('secret-top'),secret('secret-bottom')];
    expect(cpuUrgentCombatPlan(g,1,RampProfile)).toEqual(first);
    const roots=cpuEngineRootActions(g,1,[{type:'EndTurn'}]).filter(a=>a.type!=='MoveAndAttack');
    expect(cpuUrgentCombatPlan(g,1,RampProfile,roots)).toBeNull();
  });
  it('does not sell a trade as a rescue if a second shooter can still finish',()=>{
    const {g}=setup();site(g,3,3,2);
    const second=unit(g,'east-bow','Belmotte Longbowmen',2,3,3,3);
    Object.assign(second,{ranged:1,tapped:true});
    expect(cpuUrgentCombatPlan(g,1,ControlProfile)).toBeNull();
  });
  it('breaks the archer’s Ward with the weaker attacker before committing its only lethal striker',async()=>{
    const {g,bow,goons}=setup();grantWard(bow,1,g);site(g,3,1,1);
    const foot=unit(g,'foot','Foot Soldier',1,3,1,1);
    const first=cpuUrgentCombatPlan(g,1,ControlProfile);
    expect(first).toMatchObject({type:'MoveAndAttack',unitId:foot.id,attack:{kind:'unit',unitId:bow.id}});
    await applyCpuActionToGame(g,first!,1);
    const follow=cpuUrgentCombatPlan(g,1,ControlProfile);
    expect(follow).toMatchObject({type:'MoveAndAttack',unitId:goons.id,attack:{kind:'unit',unitId:bow.id}});
    await applyCpuActionToGame(g,follow!,1);
    expect(g.board[1][2].units.some(u=>u.id===bow.id)).toBe(false);
    expect(g.winner).toBeNull();
  });
});
