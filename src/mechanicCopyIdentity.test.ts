import { expect, it } from 'vitest';
import {
  activateAssimilatorSnail, availableMana, banishUnitInstance, beginCastFromHand, beginTurnForTest, fight,
  gainMana, handleUnitSummoned, killUnitDirect, playUnitFromHand, returnUnitToOwnerHand, startGameForTest,
  withModalQueueForTest, type Card, type Game, type Token,
} from './App';

const avatar = (id:string):Extract<Card,{kind:'Avatar'}> => ({id,kind:'Avatar',name:'Animist',code:'ANIMIST' as any,element:'Water',life:20,power:1});
function table(){
  const g=startGameForTest({avatars:{1:{card:avatar('one')},2:{card:avatar('two')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.phase='Main';g.turn=1;g.turnNumber=4;
  g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={id:`land-${x}-${y}`,name:'Steppe',type:'Site',controller:1,elements:['Earth'],isWater:false};}));
  gainMana(g,1,15);
  return g;
}
type Profile=Extract<Card,{kind:'Unit'}>;
function minion(g:Game,id:string,name:string,pid:1|2,extra:Partial<Profile>={}){
  const card:Profile={id:'card-'+id,kind:'Unit',name,threshold:{},cost:2,power:3,element:'Earth',spellcaster:undefined,...extra};
  const unit={...card,id,kind:'Token',x:1,y:1,region:'surface',player:pid,carrying:[],damage:0,tapped:false,_srcCard:card} as Token&{_srcCard:Profile};
  g.board[1][1].units.push(unit); return unit;
}

it.each(['cemetery','hand','banished'] as const)('Animist casts physical Magic as a named blank Spirit minion, then reverts it in %s',async zone=>{
  const g=table();const card:Extract<Card,{kind:'Spell'}>={id:'magic',kind:'Spell',name:'Craterize',element:'Earth',threshold:{Earth:1},cost:8,rarity:'Elite',text:'Discard a site. Destroy target site.',spellCode:'CRATERIZE'};
  g.handSpells[1].push(card);const before=availableMana(g,1);
  await withModalQueueForTest(req=>{if(req.kind==='confirm')req.resolve(true);else throw Error(req.title);},async()=>{
    await beginCastFromHand(g,1,card.id);
    expect(g.handSpells[1]).toContain(card); expect(availableMana(g,1)).toBe(before);
    await playUnitFromHand(g,1,0,1,'surface');
  });
  const spirit=g.board[1][0].units.find(u=>u.name===card.name) as Token&{_srcCard:Profile};
  expect(spirit).toMatchObject({name:'Craterize',power:8,subTypes:['Spirit']});
  expect(spirit._srcCard).toMatchObject({kind:'Unit',cost:8,text:'',rarity:'Elite'});
  expect(availableMana(g,1)).toBe(before-8);expect(g.handSpells[1]).toHaveLength(0);expect(g.cemetery[1]).toHaveLength(0);
  if(zone==='cemetery'){killUnitDirect(g,spirit);expect(g.cemetery[1]).toEqual([card]);}
  if(zone==='hand'){returnUnitToOwnerHand(g,spirit);expect(g.handSpells[1]).toMatchObject([{name:'Craterize',kind:'Spell',text:card.text}]);}
  if(zone==='banished')expect(banishUnitInstance(g,spirit)).toEqual(card);
});
it('Animist declares X without casting projectiles, and never stores X on the physical card',async()=>{
  const g=table(), card:Extract<Card,{kind:'Spell'}>={id:'x',kind:'Spell',name:'Arcane Barrage',element:'Air',threshold:{},cost:0,spellCode:'ARCANE_BARRAGE'};
  g.handSpells[1].push(card);const before=availableMana(g,1);
  await withModalQueueForTest(req=>{if(req.kind==='confirm')req.resolve(true);else if(req.kind==='input')req.resolve('7');else throw Error(req.title);},async()=>{
    await beginCastFromHand(g,1,card.id); await playUnitFromHand(g,1,0,1,'surface');
  });
  const spirit=g.board[1][0].units.find(u=>u.name===card.name) as Token;
  expect(spirit.power).toBe(7);expect(availableMana(g,1)).toBe(before-7);killUnitDirect(g,spirit);expect(g.cemetery[1][0]).toEqual(card);
});
it('the tapped Snail can choose either cemetery, copies printed traits without a Genesis, preserves damage, then reverts on its own turn',async()=>{
  const g=table(), snail=minion(g,'sn','Assimilator Snail',1,{power:2,subTypes:['Monster'],rarity:'Elite'});
  snail.tapped=true;snail.damage=1;
  const own={...snail._srcCard,id:'own'}, other={...snail._srcCard,id:'other',name:'Black Cat',power:2,rarity:'Unique',subTypes:['Beast'],lethal:true,text:'Deathrite → Lose a life.'};
  g.cemetery[1].push(own);g.cemetery[2].push(other);
  await withModalQueueForTest(req=>{if(req.kind!=='single')throw Error(req.title);expect(req.options).toHaveLength(2);req.resolve('2:other');},()=>activateAssimilatorSnail(g,1,snail.id));
  expect(snail).toMatchObject({name:'Black Cat',tapped:true,damage:1,subTypes:['Beast'],lethal:true,rarity:'Unique',_srcCard:other});
  expect(g.banished[2]).toEqual([other]);expect(g.cemetery[1]).toEqual([own]);
  expect(await activateAssimilatorSnail(g,1,snail.id)).toBe(false);
  g.turn=2;g.turnNumber++;beginTurnForTest(g);expect(snail.name).toBe('Black Cat');
  g.turn=1;g.turnNumber++;beginTurnForTest(g);expect(snail).toMatchObject({name:'Assimilator Snail',subTypes:['Monster'],rarity:'Elite',lethal:false});
});
it('a copied Snail dies as the physical Snail, with the copied Deathrite',async()=>{
  const g=table(),snail=minion(g,'sn','Assimilator Snail',1),corpse={...snail._srcCard,id:'enemy',name:'Kettletop Leprechaun'};
  g.decks[1].atlas=[{id:'drawn',kind:'Site',name:'Steppe',elements:['Earth']}];
  g.cemetery[2].push(corpse);await activateAssimilatorSnail(g,1,snail.id);
  killUnitDirect(g,snail);expect(g.handAtlas[1]).toHaveLength(1);
  expect(g.cemetery[1]).toMatchObject([{id:'card-sn',name:'Assimilator Snail'}]);expect(g.cemetery[2]).toEqual([]);
});
it.each([true,false])('Evil Twin enters as the chosen printed profile and strikes first only against that exact enemy: %s',async(original)=>{
  const g=table(),one=minion(g,'one','Plain soldier',2),two=minion(g,'two','Plain soldier',2),twin=minion(g,'twin','Evil Twin',1);
  one.power=8;one.lethal=true;one.tapped=true;
  await withModalQueueForTest(req=>{if(req.kind!=='single')throw Error(req.title);expect(req.allowCancel).toBe(false);req.resolve(one.id);},()=>handleUnitSummoned(g,1,twin,twin._srcCard));
  expect(twin).toMatchObject({name:'Plain soldier',power:3,tapped:false,lethal:false,subTypes:['Evil']});
  one.power=3;one.lethal=false;
  fight(g,twin,[original?one:two],true);
  expect(g.board[1][1].units.includes(twin)).toBe(original);
  if(!original)expect(g.cemetery[1]).toMatchObject([{id:'card-twin',name:'Evil Twin'}]);
});
it('Evil Twin enters with the copied Genesis once, rather than replacing an already-entered unit',async()=>{
  const g=table(), wizard=minion(g,'wiz','Land Surveyor',2), twin=minion(g,'t','Evil Twin',1);
  g.decks[1].atlas=[{kind:'Site',id:'first',name:'Steppe',elements:['Earth']},{kind:'Site',id:'second',name:'Steppe',elements:['Earth']}];
  await handleUnitSummoned(g,1,twin,twin._srcCard);
  expect(twin.name).toBe(wizard.name);expect(g.handAtlas[1]).toHaveLength(1);
});
