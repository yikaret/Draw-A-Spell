import { expect,it,vi } from 'vitest';
import { availableMana,damageUnit,fight,gainMana,grantWard,killUnitDirect,startGameForTest,withModalQueueForTest,
 type Card,type Game,type Token } from './App';
type Minion=Extract<Card,{kind:'Unit'}>;
const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',life:20,power:1});
function table(){
 const g=startGameForTest({avatars:{1:{card:avatar('one')},2:{card:avatar('two')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.phase='Main';g.turn=1;g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={type:'Site',name:'Steppe',id:`s${x},${y}`,elements:['Earth'],isWater:false,controller:1};}));return g;
}
const card=(id:string,name='Muddy Pigs'):Minion=>({id,name,kind:'Unit',power:2,cost:2,element:'Earth',threshold:{},spellcaster:undefined});
function man(g:Game,id:string,name:string,pid:1|2,extra:Partial<Token>={},x=1,y=1){
 const unit=Object.assign({id,name,kind:'Token',player:pid,x,y,region:'surface',power:2,tapped:false,damage:0,element:'Earth',carrying:[],_srcCard:card(id,name)},extra) as Token&{_srcCard:Minion;_ownerPid?:1|2};
 g.board[y][x].units.push(unit);return unit;
}
const spin=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
it.each([true,false])('Haystack restricts the Reaper’s preview and selection, not hand or cemetery (hand match: %s)',async handMatch=>{
  const g=table(), reaper=man(g,'r','Grim Reaper',1,{lethal:true}), victim=man(g,'v','Muddy Pigs',2);
  Object.assign(g.board[0][0].site!, {name:'Haystack',controller:2});
  g.decks[2].spellbook=[card('1','One'),card('2','Two'),card('3','Three'),card('4'),card('5','Hidden fifth')];
  g.cemetery[2]=[card('cem')];
  if(handMatch)g.handSpells[2]=[card('hand')];
  let prompts=0;
  await withModalQueueForTest(req=>{
    prompts++;
    expect(req.pid).toBe(1);
    expect(String(req.message).split('Spellbook: ')[1]).toBe('One, Two, Three');
    if(req.kind==='multi'){
      expect(req.options.map(item=>item.value)).toEqual(['hand']);
      req.resolve(['hand','4']); // An invalid response cannot take a hidden copy.
    }else if(req.kind==='confirm'&&!handMatch) req.resolve(true);
    else throw new Error(req.title);
  },async()=>{damageUnit(g,victim,2,{sourceUnit:reaper,isDamage:true});await spin();});
  expect(prompts).toBe(1);
  expect(g.handSpells[2]).toEqual([]);
  expect(g.cemetery[2]).toEqual([]);
  expect(g.decks[2].spellbook.map(c=>c.id).sort()).toEqual(['1','2','3','4','5']);
  expect(g.log.join(' ')).not.toContain('Hidden fifth');
});
it.each([true,false])('Grim Reaper replaces death before Deathrite; Bureau payment %s only governs the physical owner’s cemetery',async pay=>{
 const g=table(),reaper=man(g,'r','Grim Reaper',1,{lethal:true}),victim=man(g,'victim','Muddy Pigs',1);
 victim._ownerPid=2;g.avatars[1].life=10;
 const ally=man(g,'ally','Muddy Pigs',1,{},2,2),enemy=man(g,'enemy','Muddy Pigs',2,{},3,2);
 g.board[0][0].site!.name='Bureau of Occult Control';gainMana(g,1,3);
 g.cemetery[2].push(card('cem'));g.cemetery[1].push(card('untouched-cem'));
 g.handSpells[2].push(card('hand'));g.decks[2].spellbook.push(card('deck'),card('safety','Hidden scout'));
 g.decks[1].spellbook.push(card('untouched-deck'));const before=availableMana(g,1);
 const titles:string[]=[];
 await withModalQueueForTest(req=>{
  titles.push(req.title);expect(req.pid).toBe(1);
  expect(g.banished[1].map(c=>c.id)).toEqual([ally.id]);expect(g.banished[2].map(c=>c.id)).toContain(victim.id);
  if(req.kind==='confirm'&&req.title==='Bureau of Occult Control')req.resolve(pay);
  else if(req.kind==='multi'&&req.title==='Grim Reaper'){expect(String(req.message)).toContain('Hidden scout');req.resolve(req.options.map(o=>o.value));}
  else throw Error(req.title);
 },async()=>{damageUnit(g,victim,2,{sourceUnit:reaper,isDamage:true});await spin();});
 expect(titles).toEqual(['Bureau of Occult Control','Grim Reaper']);expect(availableMana(g,1)).toBe(before-(pay?2:0));
 expect(g.banished[2].map(c=>c.id).sort()).toEqual([victim.id,enemy.id,'hand','deck',...(pay?['cem']:[])].sort());
 expect(g.avatars[1].life).toBe(10);expect(g.cemetery[1].map(c=>c.id)).toEqual(['untouched-cem']);expect(g.cemetery[2].map(c=>c.id)).toEqual(pay?[]:['cem']);
 expect(g.decks[1].spellbook.map(c=>c.id)).toEqual(['untouched-deck']);
 expect(g.queue.some(e=>e.type==='UNIT_DIED')).toBe(false);expect(g.log.join(' ')).not.toContain('Hidden scout');expect(g.unitsDiedThisTurn[1]).toEqual([]);
});
it('a defending Reaper uses pooled kill credit; declining private matches still shuffles, and allied non-Reaper strikes alone never harvest',async()=>{
 const g=table(),victim=man(g,'prey','Muddy Pigs',1,{power:6,atk:0,def:3}),reaper=man(g,'r','Grim Reaper',2,{power:1}),helper=man(g,'h','Soldier',2,{power:2});
 g.handSpells[1].push(card('hand'));g.decks[1].spellbook.push(card('a','Secret One'),card('b','Secret Two'));g.avatars[1].life=10;
 const spy=vi.spyOn(Math,'random').mockReturnValue(0);try{
  await withModalQueueForTest(req=>{if(req.kind!=='multi')throw Error(req.title);expect(req.pid).toBe(2);req.resolve([]);},async()=>{fight(g,victim,[helper,reaper],true);await spin();});
 }finally{spy.mockRestore();}
 expect(g.banished[1].map(c=>c.id)).toEqual(['prey']);expect(g.handSpells[1][0].id).toBe('hand');
 expect(g.decks[1].spellbook.map(c=>c.id)).toEqual(['b','a']);expect(g.avatars[1].life).toBe(10);
 const survivor=man(g,'other','Muddy Pigs',1);damageUnit(g,survivor,3,{sourceUnit:helper});
 expect(g.cemetery[1].map(c=>c.id)).toContain('other');expect(g.avatars[1].life).toBe(13);
});
it('a prevented kill or an unattributed artifact never starts Reaper harvesting',()=>{
 const g=table(),reaper=man(g,'r','Grim Reaper',2),victim=man(g,'v','Muddy Pigs',1);grantWard(victim,1,g);
 damageUnit(g,victim,5,{sourceUnit:reaper,isDamage:true});expect(g.banished[1]).toEqual([]);expect(g.board[1][1].units).toContain(victim);
 killUnitDirect(g,victim,{sourceUnit:reaper,sourceArtifact:{name:'Other artifact'} as any});
 expect(g.banished[1]).toEqual([]);expect(g.cemetery[1].map(c=>c.id)).toEqual(['v']);
});
