import {expect,it} from 'vitest';
import {AggroProfile} from './ai/profiles';
import {activateBookOfDead,addBearerArtifactActions,availableMana,cpuTryActivatedTactics,killUnitDirect,startGameForTest,
  unitHasSubtype,withModalQueueForTest,type Artifact,type Card} from './App';
type Minion=Extract<Card,{kind:'Unit'}>;
const corpse=(id:string):Minion=>({id,kind:'Unit',name:'Grandmaster Wizard',spellcaster:true,power:3,element:'Fire',threshold:{Fire:1},cost:2,subTypes:['Mortal']});
function setup(){
  const a:Extract<Card,{kind:'Avatar'}>={id:'one',name:'Sorcerer',code:'SORCERER',kind:'Avatar',life:20,power:1,element:'Fire'};
  const g=startGameForTest({avatars:{1:{card:a},2:{card:{...a,id:'two'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
  g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={id:'s'+x+':'+y,name:'Red Desert',type:'Site',controller:1,elements:['Fire'],isWater:false};}));
  const bearer=g.avatars[1];bearer.tapped=true;
  const book:Artifact={id:'book',name:'Book of the Dead',kind:'Artifact',owner:2,player:2,carriedBy:bearer.id,x:bearer.x,y:bearer.y,region:'surface'};
  bearer.carrying.push(book.id);g.artifacts.push(book);
  g.board[0][0].site!.name='Bureau of Occult Control';
  return {g,bearer,book};
}
it('the borrowed Book lets a tapped Spellcaster bearer cast an enemy dead minion to a chosen allied site, preserve ownership, and resolve cast/Genesis',async()=>{
  const {g,bearer,book}=setup(),dead=corpse('dead'),other=corpse('other');g.cemetery[2]=[dead];g.cemetery[1]=[other];
  g.decks[1].spellbook=['a','b','c'].map(id=>corpse(id));
  g.board[0][1].site!.controller=2;const before=availableMana(g,1),enemy=availableMana(g,2);
  const actions:Array<{label:string;disabled?:boolean;onClick:()=>void}>=[];
  addBearerArtifactActions(g,bearer,1,actions,()=>{});
  expect(actions.find(a=>a.label.startsWith(book.name))?.disabled).toBe(false);
  await withModalQueueForTest(m=>{
    if(m.kind!=='single')throw Error(m.title);
    expect(m.pid).toBe(1);
    if(String(m.message).includes('dead minion')){expect(m.options.map(o=>o.value)).toEqual([other.id,dead.id]);m.resolve(dead.id);}
    else{expect(m.options.map(o=>o.value)).not.toContain('1,0,surface');m.resolve('1,1,surface');}
  },async()=>expect(await activateBookOfDead(g,1,bearer.id,book.id)).toBe(true));
  expect(g.cemetery[2]).toEqual([]);expect(g.cemetery[1]).toEqual([other]);expect(g.handSpells[1].map(c=>c.id)).toEqual(['a','b','c']);
  const raised=g.board[1][1].units.find(u=>u.name===dead.name)!;
  expect(raised).toMatchObject({player:1,_ownerPid:2,_banishOnDeath:true});
  expect(unitHasSubtype(g,raised,'Undead')).toBe(true);expect(unitHasSubtype(g,raised,'Mortal')).toBe(false);
  expect(availableMana(g,1)).toBe(before-4);expect(availableMana(g,2)).toBe(enemy);
  expect(await activateBookOfDead(g,1,bearer.id,book.id)).toBe(false);
  killUnitDirect(g,raised);expect(g.banished[2].map(c=>c.id)).toEqual([dead.id]);expect(g.banished[2][0]).toMatchObject({subTypes:['Mortal']});
});
it.each(['card cancel','location cancel','disarmed','disappeared','threshold','fee shortfall','protected'])('%s cannot spend access/casting mana, consume the use, or create a minion',async why=>{
  const {g,bearer,book}=setup(),dead=corpse('dead');g.cemetery[2]=[dead];
  if(why==='threshold')dead.threshold={Water:6};
  if(why==='protected'){g.board[0][1].site!.controller=2;g.board[0][1].site!.name='Wormelow Tump';}
  const before=availableMana(g,1);if(why==='fee shortfall')dead.cost=before-1;
  await withModalQueueForTest(m=>{
    if(m.kind!=='single' || ['threshold','fee shortfall','protected'].includes(why))throw Error('Ineligible card was offered.');
    if(String(m.message).includes('dead minion'))m.resolve(why==='card cancel'?null:dead.id);
    else{if(why==='disarmed')book.carriedBy=null;if(why==='disappeared')g.cemetery[2]=[];
      m.resolve(why==='location cancel'?null:'1,1,surface');}
  },async()=>expect(await activateBookOfDead(g,1,bearer.id,book.id)).toBe(false));
  expect(availableMana(g,1)).toBe(before);expect((book as any)._bookOfDeadTurn).toBeUndefined();
  expect(g.cemetery[2].map(c=>c.id)).toEqual(why==='disappeared'?[]:[dead.id]);
});
it('the tactical AI uses the same Book casting declaration on an opposing corpse and does not reuse the Book',async()=>{
  const {g,bearer,book}=setup(),dead={...corpse('target'),name:'Foot Soldier'};g.cemetery[2]=[dead];
  expect(await cpuTryActivatedTactics(g,1,AggroProfile)).toBe(true);
  expect(g.board.flat().flatMap(c=>c.units).some(u=>u.name===dead.name && (u as any)._banishOnDeath)).toBe(true);
  expect((book as any)._bookOfDeadTurn).toBe(g.turnNumber);expect(await activateBookOfDead(g,1,bearer.id,book.id,true)).toBe(false);
});
it('the Book can use the bearer’s treated cemetery under Mortuary, but the raised original still belongs to the opponent',async()=>{
  const {g,bearer,book}=setup(),dead={...corpse('mortal'),name:'Foot Soldier'};g.cemetery[2]=[dead];
  g.board[0][1].site!.name='Mismanaged Mortuary';g.board[0][2].site!.name='Wormelow Tump';g.board[0][2].site!.controller=2;
  await withModalQueueForTest(m=>{if(m.kind==='single'){
    if(String(m.message).includes('dead minion')){expect(m.options[0].label).toContain('P1 cemetery');m.resolve(dead.id);}
    else m.resolve('1,1,surface');
  }},async()=>expect(await activateBookOfDead(g,1,bearer.id,book.id)).toBe(true));
  const raised=g.board[1][1].units.find(u=>u.name===dead.name)!;killUnitDirect(g,raised);
  expect(g.banished[2].map(c=>c.id)).toEqual([dead.id]);expect(g.banished[1]).toEqual([]);
});
