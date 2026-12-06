import {expect,it} from 'vitest';
import {availableMana,beginExternalSpell,killUnitDirect,playUnitFromHand,prepareDeathspeaker,startGameForTest,
  syncMismanagedMortuaryCemetery,triggerCaptainBaldassare,withModalQueueForTest,type Card,type Token} from './App';

const soldier=(id:string):Extract<Card,{kind:'Unit'}>=>({id,kind:'Unit',name:'Foot Soldier',cost:1,power:1,element:'Fire',threshold:{},spellcaster:undefined});
function game(){
  const avatar:Extract<Card,{kind:'Avatar'}>={id:'a1',kind:'Avatar',name:'Avatar of Fire',code:'AVATAR_FIRE',life:20,power:1,element:'Fire'};
  const g=startGameForTest({avatars:{1:{card:avatar},2:{card:{...avatar,id:'a2'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
  g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={id:`s${x}:${y}`,name:'Red Desert',type:'Site',controller:1,elements:['Fire'],isWater:false};}));
  return g;
}
it('an odd number of Mortuaries exchanges current cemetery access; even parity and a loaded save preserve physical contents',()=>{
  const g=game(),p1=soldier('first'),p2=soldier('second');g.cemetery[1]=[p1];g.cemetery[2]=[p2];
  g.board[0][0].site!.name='Mismanaged Mortuary';syncMismanagedMortuaryCemetery(g);
  expect(g.cemetery).toEqual({1:[p2],2:[p1]});
  const loaded=JSON.parse(JSON.stringify(g)) as typeof g;
  loaded.cemetery[1]=[];loaded.cemetery[2].push(soldier('late'));
  loaded.board[0][1].site!.name='Mismanaged Mortuary';syncMismanagedMortuaryCemetery(loaded);
  expect(loaded.cemetery[1].map(c=>c.id)).toEqual([p1.id,'late']);expect(loaded.cemetery[2]).toEqual([]);
  loaded.board[0][0].site!.rubble=true;syncMismanagedMortuaryCemetery(loaded);
  expect(loaded.cemetery[2].map(c=>c.id)).toEqual([p1.id,'late']);expect(loaded.cemetery[1]).toEqual([]);
});
it.each([true,false])('Captain can cast the same physical loot across a cemetery swap (Mortuary before discard: %s); Bureau charges caster once',async early=>{
  const g=game(),loot=soldier('plunder'),other=soldier('other');g.decks[2].spellbook=[loot];g.cemetery[1]=[other];
  const cap:Token={id:'captain',kind:'Token',name:'Captain Baldassare',element:'Fire',player:1,x:1,y:1,power:4,tapped:false,damage:0,carrying:[],region:'surface'};
  g.board[1][1].units.push(cap);g.board[0][1].site!.name='Bureau of Occult Control';
  const swap=()=>{g.board[0][0].site!.name='Mismanaged Mortuary';syncMismanagedMortuaryCemetery(g);};
  if(early)swap();triggerCaptainBaldassare(g,cap,2);if(!early)swap();
  expect(g.cemetery).toEqual({1:[loot],2:[other]});
  // P2 protects its treated cemetery (the one with "other"), not its discarded spell.
  g.board[0][2].site!.name='Wormelow Tump';g.board[0][2].site!.controller=2;
  const before=availableMana(g,1),opponentMana=availableMana(g,2);
  expect(await beginExternalSpell(g,1,loot.id,'plunder')).toBe(true);
  await playUnitFromHand(g,1,1,1,'surface');
  const u=g.board[1][1].units.find(u=>u.name===loot.name)!;
  expect(u).toMatchObject({player:1,_ownerPid:2});expect(g.cemetery[1]).toEqual([]);
  expect(availableMana(g,1)).toBe(before-3);expect(availableMana(g,2)).toBe(opponentMana);
  killUnitDirect(g,u);
  expect(g.cemetery[1].map(c=>c.id)).toEqual([loot.id]);expect(g.cemetery[2]).toEqual([other]);
  expect(await beginExternalSpell(g,1,loot.id,'plunder')).toBe(false);
});
it('Deathspeaker pays once to banish the physical original to its owner, not to the controller of its treated cemetery',async()=>{
  const g=game(),dead=soldier('dead');g.avatars[1].name='Deathspeaker';g.cemetery[2]=[dead];
  g.board[0][0].site!.name='Mismanaged Mortuary';g.board[0][1].site!.name='Bureau of Occult Control';syncMismanagedMortuaryCemetery(g);
  const before=availableMana(g,1);
  await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(dead.id);},async()=>{
    expect(await prepareDeathspeaker(g,1)).toBe(true);await playUnitFromHand(g,1,1,1,'surface');
  });
  expect(g.banished[2].map(c=>c.id)).toEqual([dead.id]);expect(g.banished[1]).toHaveLength(1);
  expect(g.banished[1][0].id).not.toBe(dead.id);expect(availableMana(g,1)).toBe(before-3);
});
it('a native cemetery cast uses the treated cemetery but the summoned minion still dies into its physical pile',async()=>{
  const g=game(),dead={...soldier('specter'),name:'Recurring Specter'};g.cemetery[2]=[dead];
  g.board[0][0].site!.name='Mismanaged Mortuary';syncMismanagedMortuaryCemetery(g);
  (g as any)._pendingUnitMode={pid:1,cardId:dead.id,source:'cemetery',region:'surface'};
  await playUnitFromHand(g,1,1,1,'surface');const u=g.board[1][1].units.find(u=>u.name===dead.name)!;
  expect(u).toMatchObject({player:1,_ownerPid:2});killUnitDirect(g,u);
  expect(g.cemetery[1].map(c=>c.id)).toEqual([dead.id]);expect(g.cemetery[2]).toEqual([]);
});
it('cards removed from a swapped cemetery by Vengeful Heir are banished to the physical owner, not the treated owner',async()=>{
  const g=game(),heir={...soldier('heir'),name:'Vengeful Heir'},corpse={...soldier('fallen'),name:'Sir Fallen',subTypes:['Knight']};
  g.handSpells[1]=[heir];g.cemetery[2]=[corpse];g.board[0][0].site!.name='Mismanaged Mortuary';syncMismanagedMortuaryCemetery(g);
  g.board[0][1].site!.name='Bureau of Occult Control';const before=availableMana(g,1);
  await withModalQueueForTest(m=>{if(m.kind==='single')m.resolve(m.options.find(o=>o.label.includes('P1 cemetery'))!.value);},async()=>{
    (g as any)._pendingUnitMode={pid:1,cardId:heir.id,region:'surface'};await playUnitFromHand(g,1,1,1,'surface');
  });
  expect(g.banished[2].map(c=>c.id)).toEqual([corpse.id]);expect(g.banished[1]).toEqual([]);expect(availableMana(g,1)).toBe(before-3);
});
