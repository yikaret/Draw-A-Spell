import {describe,it,expect} from 'vitest';
import {handleUnitSummoned,runPlacedSiteGenesisForTest,moveUnitTo,settleTriggeredWork,startGameForTest,withModalQueueForTest,wardCount,type Card,type Game,type Token} from './App';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
const card=(name:string,plus:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({name,id:name,kind:'Unit',element:'Earth',power:12,cost:1,threshold:{},spellcaster:false,...plus});
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=card(name),t={...c,_srcCard:c,id:'u-'+name,name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string):Extract<Card,{kind:'Spell'}>=>({name,id:name,kind:'Spell',cost:1,threshold:{},element:'Fire'});

const gen=(g:Game,t:Token)=>settleTriggeredWork(g,()=>handleUnitSummoned(g,t.player,t,(t as any)._srcCard));
describe('Phase 06 | additional site and minion Genesis',()=>{
 it('Kelp Cavern looks at the bottom, ignores enemy Haystack, physically moves the chosen spell and orders the remainder',async()=>{
  const g=board(),all=['A','B','C','D','E'].map(n=>spell(n));g.decks[1].spellbook=[...all];
  Object.assign(g.board[2][2].site!,{name:'Haystack',controller:2});
  g.board[1][1].site!.name='Kelp Cavern';let prompts=0;
  await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);expect(q.options.map(o=>o.value)).toEqual(prompts===0?['C','D','E']:['C','E']);q.resolve(++prompts===1?'D':'C');},()=>settleTriggeredWork(g,()=>{
    runPlacedSiteGenesisForTest(g,1,1,1,{id:'kc',kind:'Site',name:'Kelp Cavern',elements:['Water']});}));
  expect(g.decks[1].spellbook.map(c=>c.id)).toEqual(['D','A','B','E','C']);expect(g.handSpells[1]).toHaveLength(0);
 });
 it.each([true,false])('actual unburrow offers only true Deserts; mummy controller chooses the enemy Desert Genesis: %s',async take=>{
   const g=board(),m=unit(g,'Khamaseen Mummy',1,1,{region:'underground',burrowing:true});
   const desert=g.board[1][2].site!;Object.assign(desert,{name:'Red Desert',controller:2});
   g.board[0][1].site!.name='Desert Bloom';g.board[1][3].site!.name='Far Victim Site';const foe=unit(g,'foe',3,1,{player:2});const byMummy=unit(g,'friend',1,1);let prompts=0;
   await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);prompts++;
     if(q.title==='Khamaseen Mummy'){expect(q.options.map(o=>o.value)).toEqual([desert.id]);q.resolve(take?desert.id:null);}
     else{expect(q.title).toBe('Red Desert');q.resolve(q.options.find(o=>o.label.includes('Far Victim Site'))!.value);}
   },()=>settleTriggeredWork(g,()=>moveUnitTo(g,m,1,1,'surface',{sourcePlayer:1,sourceUnit:m})));
   expect(m.region).toBe('surface');expect(prompts).toBe(take?2:1);expect(foe.damage).toBe(take?1:0);expect(byMummy.damage).toBe(0);
 });
 it.each([0,2,3])('Poachers search the chosen opposing spellbook, banishing exactly %i real Beasts then shuffling',async amount=>{
   const g=board(),p=unit(g,'Kingswood Poachers'),beasts=['One','Two','Three','Four'].map(n=>card(n,{subTypes:['Beast']})),non=card('Mortal',{subTypes:['Mortal']});g.decks[2].spellbook=[beasts[0],non,...beasts.slice(1)];
   g.decks[1].spellbook=[spell('Untouched')];let prompts=0;
   await withModalQueueForTest(q=>{if(q.kind==='single'){q.resolve(2);return;}if(q.kind!=='multi')throw Error(q.title);prompts++;
    expect(q.options.map(o=>o.value)).toEqual(beasts.map(c=>c.id));q.resolve(prompts===1&&amount===3?beasts.map(c=>c.id):beasts.slice(0,amount).map(c=>c.id));},()=>gen(g,p));
   expect(g.banished[2].map(c=>c.id)).toEqual(beasts.slice(0,amount).map(c=>c.id));expect(g.banished[1]).toEqual([]);expect(g.decks[2].spellbook).toHaveLength(5-amount);expect(g.decks[1].spellbook[0].id).toBe('Untouched');expect(g.log).toContain('Kingswood Poachers shuffles P2’s spellbook.');
 });
 it.each(['ward','heal'])('Kissers can choose either mode, including Warding an enemy without healing their wounds: %s',async mode=>{
  const g=board(),k=unit(g,'Kissers of Wounds'),enemy=unit(g,'enemy',2,2,{player:2,damage:3}),under=unit(g,'buried',1,1,{region:'underground',damage:1});g.avatars[1].life=12;
  await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);expect(q.options.map(o=>o.value)).toEqual(['heal',enemy.id]);q.resolve(mode==='heal'?'heal':enemy.id);},()=>gen(g,k));
  expect(wardCount(enemy)).toBe(mode==='heal'?0:1);expect(enemy.damage).toBe(3);expect(g.avatars[1].life).toBe(mode==='heal'?14:12);expect(wardCount(under)).toBe(0);
 });
});
