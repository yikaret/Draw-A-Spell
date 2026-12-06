import { expect, it, vi } from 'vitest';
import {activateBalorGaze, activateAsmodeus, activateEriksCuriosa, pickUpArtifacts, grantWard, type Artifact, resolveBoneyardGenesis, startGameForTest, withModalQueueForTest, endTurnForTest, handleUnitSummoned, beginCastFromHand, resolvePendingPlayOnCell,
  settleTriggeredWork, type Game,type Card,type PlayerId,type Region,type Token} from './App';
import { availableMana, gainMana, spendMana, strikeSiteDirectly } from './App';
import {runSpell} from './abilities/spells';

function world(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, name: 'Sorcerer', kind: 'Avatar', element: 'Air', life: 20, power: 1, code: 'SORCERER',
  });
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3; g.firstTurnSiteLock = { 1: false, 2: false };
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { type: 'Site', id: `s${x},${y}`, name: 'Valley', isWater: false, elements: ['Earth'], controller: 1 };
  }
  return g;
}

function add(g: Game, id: string, player: PlayerId, x: number, y: number, region: Region = 'surface'): Token {
  const u: Token = { id, name: id, kind: 'Token', player, x, y, region, power: 8, damage: 0, carrying: [], tapped: false, element: 'Earth' };
  g.board[y][x].units.push(u);
  return u;
}


const creature = (name:string,power=4): Extract<Card,{kind:'Unit'}> => ({
  id:name, kind:'Unit', name, cost:1, power, threshold:{}, element:'Earth', spellcaster:undefined,
});
const blaze: Extract<Card,{kind:'Spell'}> = {id:'blaze',kind:'Spell',name:'Blaze of Glory',element:'Fire',cost:3,threshold:{}};

it('Balor chooses one ray through void and must hit one at each occupied location, even below the same square', async () => {
  const g = world(), b = add(g,'Balor of the Evil Eye',1,0,1);
  const first = add(g,'Spared choice',1,1,1), second = add(g,'Chosen',2,1,1);
  const below = add(g,'Burrower',1,1,1,'underground'), unrelated = add(g,'Elsewhere',2,0,2);
  g.board[1][2].site = null;
  const voidUnit = add(g,'Voidwalker',2,2,1,'void'), beyond = add(g,'Far',1,3,1);
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw Error(req.title);
    if (req.options.some(v=>v.value === 'E')) req.resolve('E');
    else {expect(req.allowCancel).toBe(false); req.resolve(second.id);}
  }, async () => {
    expect(await activateBalorGaze(g,1,b.id)).toBe(true);
    expect(await activateBalorGaze(g,1,b.id)).toBe(false);
  });
  expect([first,second,below,voidUnit,beyond,unrelated].map(u=>u.damage)).toEqual([0,2,2,2,2,0]);
});
it.each([1,2] as const)('Boneyard: non-active chooses and resolves Genesis first with BOTH minions present on P%i turn',async active=>{
  const g=world(), other=active===1?2:1; g.turn=active;
  const inactive=creature('Sinterfee'), current=creature('Apprentice Wizard');
  g.cemetery[other]=[inactive];g.cemetery[active]=[current];
  const draw=creature('Drawn');g.decks[active].spellbook=[draw];
  const choices:number[]=[];
  let paused=false;
  await withModalQueueForTest(req=>{
    if(req.kind!=='single') throw Error(req.title);
    if(req.title==='Boneyard') {choices.push(req.pid!);expect(g.board[1][1].units).toHaveLength(0);req.resolve(req.options[0].value);}
    else {
      expect(req.title).toBe('Sinterfee');
      expect(g.board[1][1].units.map(u=>u.name).sort()).toEqual(['Apprentice Wizard','Sinterfee']);
      expect(g.handSpells[active]).not.toContain(draw);paused=true;
      req.resolve(req.options[0].value);
    }
  },()=>resolveBoneyardGenesis(g,1,1));
  expect(choices).toEqual([other,active]);expect(paused).toBe(true);
  expect(g.handSpells[active]).toContain(draw);
  expect(g.cemetery[1]).toEqual([]);expect(g.cemetery[2]).toEqual([]);
});
it('Boneyard: a simultaneously entering Order of the White Wing cannot banish the other entrant',async()=>{
  const g=world();g.cemetery[1]=[creature('Order of the White Wing')];g.cemetery[2]=[creature('Foot Soldier')];
  await withModalQueueForTest(req=>{if(req.kind==='single')req.resolve(req.options[0].value);},()=>resolveBoneyardGenesis(g,1,1));
  expect(g.board[1][1].units).toHaveLength(2);expect(g.banished[2]).toHaveLength(0);
});
it('Blaze of Glory lets the caster choose the fighting Avatar and delays its Death Blow until the fights finish',async()=>{
  const g=world(), av=g.avatars[1], rival=g.avatars[2];
  g.board[rival.y][rival.x].units=g.board[rival.y][rival.x].units.filter(u=>u.id!==rival.id);
  rival.x=av.x;rival.y=av.y;g.board[av.y][av.x].units.push(rival);
  for(const u of [av,rival])Object.assign(u,{deathsDoor:true,life:0,_deathDoorTurn:g.turnNumber-1});
  add(g,'Other ally',1,av.x,av.y);
  await withModalQueueForTest(req=>{if(req.kind==='single')req.resolve(av.id);},()=>runSpell(g,1,blaze,{kind:'immediate'}));
  expect(g.winner).toBe(1);
});
it('Blaze of Glory resolves a Deathrite summon before checking for an unfought enemy; lethal wounds take effect at the end',async()=>{
  const g=world(), fighter=add(g,'Fighter',1,0,1);fighter.power=3;
  const foe=add(g,'Estranged Loner',2,0,1);foe.power=3;(foe as any)._srcCard=creature(foe.name,3);
  g.board[1][0].site!.controller=2;
  const hybrid=creature('Horrible Hybrids',2);g.decks[2].collection=[hybrid];
  await withModalQueueForTest(req=>{
    if(req.kind==='confirm' && req.title.includes('Estranged')){expect(g.board[1][0].units).toContain(fighter);req.resolve(true);return;}
    if(req.kind!=='single')throw Error(req.title);
    if(req.title.includes('Estranged')){expect(g.board[1][0].units).toContain(fighter);req.resolve(hybrid.id);}
    else req.resolve(fighter.id);
  },()=>runSpell(g,1,blaze,{kind:'immediate'}));
  expect(g.log.some(l=>l.includes('fought 2 time'))).toBe(true);
  expect(g.cemetery[2].map(c=>c.name)).toContain(hybrid.name);
  expect(g.board[1][0].units).not.toContain(fighter);
});
it('Falling Star waits for a held Genesis and for its impact victim’s Deathrite before disposing of the aura or ending the turn',async()=>{
  const g=world(), source={ id:'star',kind:'Aura' as const, name:'Falling Star', player:1 as const,element:'Air' as const,cost:4,
    threshold:{},shape:'2x2' as const,anchor:{x:1,y:1},_fallingStarTurns:1};
  const entrant=creature('Sinterfee',6), foe=add(g,'Sacred Stag',2,1,1);foe.power=1;(foe as any)._srcCard=creature(foe.name,1);
  g.auras.push(source);g.handSpells[1]=[entrant];
  let genesis:(()=>void)|undefined,death:(()=>void)|undefined;
  await withModalQueueForTest(req=>{
    if(req.kind==='single'&&req.title==='Falling Star') req.resolve(req.options.some(o=>o.value===entrant.id)?entrant.id:{x:1,y:1});
    else if(req.kind==='single'&&req.title==='Sinterfee')genesis=()=>req.resolve(null);
    else if(req.kind==='confirm'&&req.title==='Sacred Stag')death=()=>req.resolve(true);
    else throw Error(req.title);
  },async()=>{
    endTurnForTest(g);
    await vi.waitFor(()=>expect(genesis).toBeTypeOf('function'));
    expect(g.board[1][1].units).toContain(foe);expect(g.auras).toContain(source);
    genesis!();
    await vi.waitFor(()=>expect(death).toBeTypeOf('function'));
    expect(g.turn).toBe(1);expect(g.auras).toContain(source);
    death!();
    await vi.waitFor(()=>expect(g.turn).toBe(2));
    expect(g.auras).not.toContain(source);expect(g.board[1][1].site).toHaveProperty('_ward',1);
  });
});

function relic(g:Game,name:string,x:number,y:number,region:Region='surface',carriedBy?:string):Artifact{
  const a:Artifact={kind:'Artifact',id:name,name,x,y,region,owner:1,player:1,carriedBy:carriedBy??null};
  g.artifacts.push(a);if(!carriedBy)g.board[y][x].artifacts.push(a);
  return a;
}
it('Asmodeus destroys other surface permanents and the physical site, but not the Avatar or an underground occupant',()=>{
  const g=world(),av=g.avatars[1],{x,y}=av,b=add(g,'Asmodeus',1,x,y),victim=add(g,'Victim',2,x,y);
  (victim as any)._srcCard=creature(victim.name);b.stealth=true;const buried=add(g,'Burrower',2,x,y,'underground');
  const site=g.board[y][x].site!,a=relic(g,'Chalice',x,y),deep=relic(g,'Deep Chalice',x,y,'underground');
  g.auras.push({id:'cloud',name:'Cloud',kind:'Aura',player:2,threshold:{},element:'Air',cost:1,anchor:{x,y},shape:'single'});
  expect(activateAsmodeus(g,b)).toBe(true);
  expect(activateAsmodeus(g,b)).toBe(false);
  expect(g.board[y][x].units).toEqual(expect.arrayContaining([av,b,buried]));
  expect(g.board[y][x].units).not.toContain(victim);expect(av.life).toBe(20);
  expect(g.board[y][x].site?.rubble).toBe(true);expect(g.cemetery[1].map(c=>c.id)).toContain(site.id);
  expect(g.auras).toHaveLength(0); expect(g.artifacts).not.toContain(a);expect(g.artifacts).toContain(deep);
});
it('Asmodeus cannot destroy Bedrock or a Warded minion; Ward breaks and Stealth is spent',()=>{
  const g=world(),b=add(g,'Asmodeus',1,1,1),protectedMinion=add(g,'Protected',2,1,1);
  g.board[1][1].site!.name='Bedrock';b.stealth=true;grantWard(protectedMinion,1,g);
  expect(activateAsmodeus(g,b)).toBe(true);expect(protectedMinion.damage).toBe(0);
  expect((protectedMinion as any)._ward??0).toBe(0);expect(g.board[1][1].site?.name).toBe('Bedrock');
});
it('Blasphemy deals simultaneous damage to sites, selects before destroying, then taps and skips the next untap',async()=>{
  const g=world();g.turn=2;
  const first=add(g,'Active',2,1,1),second=add(g,'Non-active',1,1,1),below=add(g,'Burrowed',1,1,1,'underground');
  const a=relic(g,'A',1,1),b=relic(g,'B',1,1),c=relic(g,'C',1,1),d=relic(g,'Buried relic',1,1,'underground');
  const order:number[]=[];
  await withModalQueueForTest(req=>{
    if(req.kind!=='single')throw Error(req.title);order.push(req.pid!);
    expect(g.avatars[1].life).toBe(17);expect(g.artifacts).toEqual([a,b,c,d]);expect(first.tapped).toBe(false);
    if(req.pid===2)req.resolve(b.id);else{expect(req.options.map(o=>o.value)).not.toContain(b.id);req.resolve(c.id);}
  },()=>runSpell(g,2,{name:'Blasphemy'},{kind:'immediate'}));
  expect(order).toEqual([2,1]);expect(g.artifacts).toEqual([a]);
  expect(g.board[1][1].site?.name).toBe('Valley');for(const u of [first,second,below]){expect(u.tapped).toBe(true);expect(u.skipUntapOnce).toBe(true);}
});
it('Blasphemy: one Ward prevents the simultaneous damage from both resident minions',async()=>{
  const g=world();add(g,'First',1,1,1);add(g,'Second',2,1,1);
  grantWard(g.board[1][1].site!,1,g);
  await runSpell(g,1,{name:'Blasphemy'},{kind:'immediate'});
  expect(g.avatars[1].life).toBe(20);expect(g.board[1][1].site?.name).toBe('Valley');
});
it("Erik's Curiosa is picked up intact; its controller chooses from their own collection, banishing the original to its owner",async()=>{
  const g=world(), bearer=add(g,'Collector',1,1,1);
  const item=relic(g,"Erik's Curiosa",1,1);Object.assign(item,{owner:2,_cardOwnerPid:2,_srcCard:{id:'physical',kind:'ArtifactCard',name:item.name,cost:1}});
  const choice:Extract<Card,{kind:'Site'}>={id:'chosen',kind:'Site',name:'Chosen Site',elements:[]};
  const untouched=creature('Untouched');g.decks[1].collection=[untouched,choice];
  await pickUpArtifacts(g,1,bearer.id);
  expect(g.artifacts).toContain(item);expect(g.banished[2]).toHaveLength(0);
  await withModalQueueForTest(req=>{
    if(req.kind!=='single')throw Error(req.title);
    if(req.pid===2) req.resolve('play');else req.resolve(choice.id);
  },()=>activateEriksCuriosa(g,1,item.id));
  expect(g.banished[2].map(c=>c.id)).toEqual(['physical']);expect(g.handAtlas[1]).toContain(choice);
  expect(g.decks[1].collection).toEqual([untouched]);expect(g.artifacts).not.toContain(item);
});
it.each([false,true])("Erik's Curiosa settles Bureau before the rip, allowing the separate fee to be declined (pay=%s)",async pay=>{
  const g=world(),bearer=add(g,'Collector',1,1,1),item=relic(g,"Erik's Curiosa",1,1,'surface',bearer.id),reward=creature('Reward');
  g.decks[1].collection=[reward];g.board[0][0].site!.name='Bureau of Occult Control';
  const before=availableMana(g,1);let offered=false;
  await withModalQueueForTest(req=>{
    if(req.kind==='confirm'){expect(g.artifacts).toContain(item);offered=true;req.resolve(pay);}
    else if(req.kind==='single' && req.pid===2)req.resolve('play');
    else if(req.kind==='single'){expect(pay && offered).toBe(true);req.resolve(reward.id);}
    else throw Error(req.title);
  },()=>activateEriksCuriosa(g,1,item.id));
  expect(offered).toBe(true);expect(g.artifacts).not.toContain(item);expect(availableMana(g,1)).toBe(before-(pay?2:0));
  expect(g.decks[1].collection).toEqual(pay?[]:[reward]);expect(g.handSpells[1].includes(reward)).toBe(pay);
});
it("the opponent can concede before Erik's Curiosa is ripped",async()=>{
  const g=world(), bearer=add(g,'Collector',1,1,1),item=relic(g,"Erik's Curiosa",1,1,'surface',bearer.id);
  await withModalQueueForTest(req=>{if(req.kind==='single')req.resolve('concede');},()=>activateEriksCuriosa(g,1,item.id));
  expect(g.winner).toBe(1);expect(g.artifacts).toContain(item);expect(g.banished[1]).toHaveLength(0);
});

it.each(['The Ninth Legion','Sir Tom Thumb'])('Feign Death sends the physical %s to its owner once without a kill',async name=>{
  const g=world(),u=add(g,name,1,0,1);const card=creature(name);
  Object.assign(u,{_ownerPid:2,_srcCard:card});g.decks[1].spellbook=[creature('Drawn')];
  await runSpell(g,1,{name:'Feign Death'},{kind:'click',x:0,y:1});
  expect(g.handSpells[2].map(c=>c.id)).toEqual([card.id]);
  expect(g.board[1][0].units).not.toContain(u);expect(g.cemetery[2]).toEqual([]);
  expect(g.queue.filter(e=>e.type==='UNIT_DIED')).toEqual([]);
});
it('Feign Death runs Bitten’s enemy Skeleton Deathrite without killing its source',async()=>{
  const g=world(),u=add(g,'Bitten',1,0,1);(u as any)._srcCard=creature(u.name);
  g.decks[1].spellbook=[creature('Drawn')];
  await runSpell(g,1,{name:'Feign Death'},{kind:'click',x:0,y:1});
  expect(g.board[1][0].units).toContainEqual(expect.objectContaining({name:'Skeleton',player:2}));
  expect(g.board[1][0].units).toContain(u);expect(u.stealth).toBe(true);
});
it('Feign Death on Nosferatu resummons one fresh piece representing the original card',async()=>{
  const g=world(),u=add(g,'Nosferatu',1,0,1),c={...creature(u.name),burrowing:true};
  Object.assign(u,{_srcCard:c,_ownerPid:1});g.decks[1].spellbook=[creature('Drawn')];
  await runSpell(g,1,{name:'Feign Death'},{kind:'click',x:0,y:1});
  const all=g.board.flat().flatMap(cell=>cell.units).filter(v=>v.name==='Nosferatu');
  expect(all).toHaveLength(1);expect(all[0].id).not.toBe(u.id);
  expect(all[0]).toMatchObject({region:'underground',_srcCard:c});
  expect(g.cemetery[1]).toHaveLength(0);
});
it('Feign Death on Squeakers summons Pigs of the Sounder, not Grand Old Boar',async()=>{
  const g=world(),u=add(g,'Squeakers',1,0,1);
  Object.assign(u,{_srcCard:creature(u.name)});g.decks[1].spellbook=[creature('Pigs of the Sounder'),creature('Grand Old Boar')];
  await runSpell(g,1,{name:'Feign Death'},{kind:'click',x:0,y:1});
  expect(g.board[1][0].units.map(v=>v.name)).toEqual(['Squeakers','Pigs of the Sounder']);
  expect(g.handSpells[1][0].name).toBe('Grand Old Boar');
});
it('Feign Death on a copy of Nosferatu brings back the physical minion, not a new Nosferatu card', async()=>{
  const g=world(),u=add(g,'Nosferatu',1,0,1),actual={...creature('Borrowed form'),burrowing:true};
  Object.assign(u,{_srcCard:{...creature('Nosferatu'),burrowing:true},_ownerPid:2,_physicalFormCard:actual});
  await runSpell(g,1,{name:'Feign Death'},{kind:'click',x:0,y:1});
  const live=g.board.flat().flatMap(c=>c.units).filter(v=>v.kind!=='Avatar');
  expect(live).toHaveLength(1);expect(live[0]).toMatchObject({name:actual.name,_ownerPid:2,_srcCard:actual,region:'underground'});
});

it.each([true,false])('Mortal Soil waits for its own controller’s Bureau decision before site life loss (pay=%s)',async pay=>{
  const g=world(),u=add(g,'Striker',1,1,1),a=creature('First corpse'),b=creature('Chosen corpse');
  g.board[1][1].site!.controller=1;g.board[0][0].site!.name='Bureau of Occult Control';
  g.turn=2;g.cemetery[2]=[a,b];gainMana(g,2,5);const mana=availableMana(g,2);
  g.auras.push({id:'soil',kind:'Aura',name:'Mortal Soil',player:2,element:'Earth',cost:5,threshold:{},shape:'2x2',anchor:{x:0,y:0}});
  let answer:undefined|((yes:boolean)=>void);
  await withModalQueueForTest(m=>{
    expect(m.pid).toBe(2);
    if(m.kind==='confirm'){answer=m.resolve;return;}
    if(m.kind==='single'){expect(pay).toBe(true);expect(m.allowCancel).toBe(false);m.resolve(b.id);return;}
    throw Error(m.title);
  },async()=>{
    const resolving=strikeSiteDirectly(g,u);
    expect(answer).toBeDefined();expect(g.avatars[1].life).toBe(20);expect(g.cemetery[2]).toEqual([a,b]);
    answer!(pay);await resolving;
  });
  expect(availableMana(g,2)).toBe(mana-(pay?2:0));
  expect(g.avatars[1].life).toBe(pay?20:12);
  expect(g.auras.some(c=>c.id==='soil')).toBe(pay);
  expect(g.banished[2].map(c=>c.id)).toEqual(pay?[b.id]:[]);
  expect(g.cemetery[2].some(c=>c.id===a.id)).toBe(true);
});
it('two strikes cannot use the same Mortal Soil corpse or hand off the turn during an outstanding decision',async()=>{
  const g=world(),u=add(g,'Striker',1,1,1),body=creature('Sole corpse');
  g.cemetery[1]=[body];g.board[0][0].site!.name='Bureau of Occult Control';
  g.auras.push({id:'soil',kind:'Aura',name:'Mortal Soil',player:1,element:'Earth',cost:5,threshold:{},shape:'2x2',anchor:{x:0,y:0}});
  const startTurn=g.turnNumber;let count=0,confirm:undefined|((yes:boolean)=>void);
  await withModalQueueForTest(m=>{if(m.kind!=='confirm')throw Error(m.title);count++;confirm=m.resolve;},async()=>{
    const x=strikeSiteDirectly(g,u),y=strikeSiteDirectly(g,u);
    endTurnForTest(g);expect(g.turnNumber).toBe(startTurn);expect(g.avatars[1].life).toBe(20);
    expect(count).toBe(1);confirm!(true);await Promise.all([x,y]);
  });
  expect(count).toBe(1);expect(g.banished[1].map(c=>c.id)).toEqual([body.id]);
  expect(g.avatars[1].life).toBe(12);expect(g.auras.some(a=>a.id==='soil')).toBe(false);
});
it.each(['cancel','hand','cemetery','shortfall','stale'] as const)('I Am Colossus! stages collateral and a separate fee only for actual grave use: %s',async mode=>{
  const g=world(),grave=creature('Grave'),hand=creature('Hand'),art:Extract<Card,{kind:'ArtifactCard'}>={kind:'ArtifactCard',id:'colossus',name:'I Am Colossus!',cost:4,isAutomaton:true};
  g.board[0][0].site!.name='Bureau of Occult Control';g.handSpells[1]=[art,hand];g.cemetery[1]=[grave];
  spendMana(g,1,availableMana(g,1)-(mode==='shortfall'?4:mode==='hand'?3:6));const before=availableMana(g,1);
  let offered=false,confirmed=false;
  await withModalQueueForTest(m=>{
    if(m.kind==='multi'){
      offered=true;expect(availableMana(g,1)).toBe(before);m.resolve([m.options.find(o=>o.label.startsWith(mode==='hand'?hand.name:grave.name))!.value]);
    }else if(m.kind==='confirm'){
      confirmed=true;expect(g.cemetery[1]).toContain(grave);expect(g.handSpells[1]).toContain(hand);
      if(mode==='stale')g.cemetery[1]=[];m.resolve(mode!=='cancel');
    }else if(m.kind==='single')m.resolve(m.options[0].value);else throw Error(m.title);
  },async()=>{await beginCastFromHand(g,1,art.id);await resolvePendingPlayOnCell(g,0,1);});
  expect(offered).toBe(true);const success=mode==='hand'||mode==='cemetery';
  if(success||mode==='cancel'||mode==='stale')expect(confirmed).toBe(true);
  expect(g.artifacts.some(a=>a.name===art.name)).toBe(success);
  expect(availableMana(g,1)).toBe(before-(mode==='cemetery'?5:mode==='hand'?3:0));
  expect(g.handSpells[1].includes(art)).toBe(!success);expect(g.handSpells[1].includes(hand)).toBe(mode!=='hand');
  expect(g.banished[1].map(c=>c.id)).toEqual(success?[mode==='hand'?hand.id:grave.id]:[]);
});
it('Mortal Soil banishes a card from its treated cemetery to the real owner under Mismanaged Mortuary',async()=>{
  const g=world(),corpse=creature('Their minion'),striker=add(g,'Striker',2,1,1);
  g.cemetery[2]=[corpse];g.board[0][0].site!.name='Mismanaged Mortuary';
  g.auras.push({id:'soil',kind:'Aura',name:'Mortal Soil',player:1,element:'Earth',cost:5,threshold:{},shape:'2x2',anchor:{x:0,y:0}});
  await strikeSiteDirectly(g,striker);
  expect(g.avatars[1].life).toBe(20);expect(g.banished[1]).toEqual([]);expect(g.banished[2].map(c=>c.id)).toEqual([corpse.id]);
});
it('Corpse Explosion assigns corpses from either cemetery to chosen sites, hits both depths and the Avatar, ignores void, and banishes after damage',async()=>{
  const g=world(),av=g.avatars[1];const x=av.x-1,y=av.y-1;
  g.board[y][x+1].site=null;
  const burrowed=add(g,'Underground enemy',2,x+1,y+1,'underground'),v=add(g,'Invisible void',1,x+1,y,'void');
  const p=creature('The first corpse',2),q=creature('Other cemetery',4);
  g.cemetery[1]=[p];g.cemetery[2]=[q];
  let sitePicks=0;
  await withModalQueueForTest(req=>{
    if(req.kind!=='single')throw Error(req.title);
    if(req.title.endsWith('Site'))req.resolve(sitePicks++===0?g.board[y+1][x+1].site!.id:g.board[y][x].site!.id);
    else req.resolve(q.id);
  },()=>runSpell(g,1,{name:'Corpse Explosion'},{kind:'click',x,y}));
  expect(av.life).toBe(16);expect(burrowed.damage).toBe(4);expect(v.damage).toBe(0);
  expect(g.banished[1]).toContainEqual(p);expect(g.banished[2]).toContainEqual(q);
  expect(g.board.flat().flatMap(c=>c.units).some(u=>u.name===q.name)).toBe(false);
});
it('Corpse Explosion rejects a clipped board edge without spending a corpse',async()=>{
  const g=world(),p=creature('Still dead',2);g.cemetery[1]=[p];
  expect(await runSpell(g,1,{name:'Corpse Explosion'},{kind:'click',x:g.width-1,y:0})).toBe(false);
  expect(g.cemetery[1]).toEqual([p]);
});
it('Craterize strikes the original underwater occupants, skips void, and records the actual destroyed site; a raw copy does not discard again',async()=>{
  const g=world(),site=g.board[1][1].site!;Object.assign(site,{isWater:true,elements:['Water']});
  g.board[1][2].site=null;const voidUnit=add(g,'Void bystander',2,2,1,'void');
  const deep=add(g,'Deep victim',2,1,1,'underwater');deep.power=15;
  const above=add(g,'Above',1,1,1);above.power=15;
  await runSpell(g,1,{name:'Craterize'},{kind:'click',x:1,y:1,declaredCraterizeSiteId:site.id});
  expect([deep.damage,above.damage,voidUnit.damage]).toEqual([10,10,0]);
  expect(g.board[1][1].site?.rubble).toBe(true);expect(g.cemetery[1].map(c=>c.id)).toContain(site.id);
  expect(await runSpell(g,1,{name:'Craterize'},{kind:'click',x:1,y:1,declaredCraterizeSiteId:site.id})).toBe(false);
});

it.each(['Angry Mob','Mage Slayer','Mesmer Demon','Screamer','Shameless Squire','Vile Imp'])(
  'Earl is not a legal target of the Ordinary %s Genesis, even when its other targeting requirements match',async name=>{
    const g=world(),earl=add(g,'Earl of the Ivory Towers',2,0,1),source=add(g,name,1,1,1);
    Object.assign(earl,{_srcCard:{...creature(earl.name),rarity:'Elite',spellcaster:true},spellcaster:true});
    const printed={...creature(name),rarity:'Ordinary' as const};
    Object.assign(source,{_srcCard:printed});
    await withModalQueueForTest(req=>{
      if(req.kind==='single'){expect(req.options.every(o=>!o.label.includes(earl.name))).toBe(true);req.resolve(null);}
      else throw Error(req.title);
    },async()=>{await handleUnitSummoned(g,1,source,printed);await Promise.resolve();});
    expect(g.board[1][0].units).toContain(earl);expect(earl.tapped).toBe(false);expect(earl.damage).toBe(0);
});
it('Silencing the Earl removes protection from an Ordinary non-Magic targeted kill',async()=>{
  const g=world(),earl=add(g,'Earl of the Ivory Towers',2,0,1),source=add(g,'Angry Mob',1,1,1);
  Object.assign(earl,{_srcCard:{...creature(earl.name),rarity:'Elite'},_geometrySilenced:true});
  const printed={...creature(source.name),rarity:'Ordinary' as const};
  await handleUnitSummoned(g,1,source,printed);
  expect(g.board[1][0].units).not.toContain(earl);expect(g.cemetery[2].map(c=>c.name)).toContain(earl.name);
});
it('Craterize spends its Site discard before a responding Sturmgeist kills the caster; the target is spared',async()=>{
  const g=world();Object.assign(g,{_cpuPlayerIds:[1]});
  const mage=add(g,'Fragile caster',1,1,1);mage.spellcaster=true;mage.def=1;
  add(g,'Sturmgeist',2,1,2);
  const meteor={id:'meteor',kind:'Spell' as const,name:'Craterize',element:'Earth' as const,cost:2,threshold:{},_exclusiveToUnitId:mage.id};
  const discard={id:'cost',name:'Discard me',kind:'Site' as const,elements:[]};
  g.handSpells[1]=[meteor];g.handAtlas[1]=[discard];
  await beginCastFromHand(g,1,meteor.id);await resolvePendingPlayOnCell(g,4,3);
  expect(g.handAtlas[1]).not.toContain(discard);expect(g.cemetery[1].map(c=>c.id)).toContain(discard.id);
  expect(g.cemetery[1].map(c=>c.id)).toContain(meteor.id);
  expect([...g.log].reverse().join(' ')).toMatch(/discarded Discard me.*Sturmgeist.*resolves without effect/);
  expect(g.board[3][4].site?.name).toBe('Valley');
});
it('Feign Death waits for a distant allied minion to be Warded before drawing; Lamorak can strike an Avatar at his own location', async()=>{
  const g=world(),martyr=add(g,'Martyrs of Tomorrow',1,0,0),ally=add(g,'Distant ally',1,4,3);
  const top=creature('Reward');g.decks[1].spellbook=[top,creature('Second')];
  let answer:(()=>void)|undefined;
  await withModalQueueForTest(req=>{if(req.kind==='single'){
    expect(req.title).toBe('Martyrs of Tomorrow');answer=()=>req.resolve(ally.id);
  }},async()=>{
    const resolving=runSpell(g,1,{name:'Feign Death'},{kind:'click',x:0,y:0});
    await vi.waitFor(()=>expect(answer).toBeTypeOf('function'));
    expect(g.decks[1].spellbook).toContain(top);answer!();await resolving;
  });
  expect(ally).toHaveProperty('_ward',1);expect(g.handSpells[1]).toContain(top);expect(martyr.stealth).toBe(true);
  const enemy=g.avatars[2],lamorak=add(g,'Sir Lamorak',1,enemy.x,enemy.y);lamorak.power=4;
  await runSpell(g,1,{name:'Feign Death'},{kind:'click',x:enemy.x,y:enemy.y});
  expect(enemy.life).toBe(16);expect(g.board[enemy.y][enemy.x].units).toContain(lamorak);
});

it('nested Genesis: a Dryad plays Boneyard; the outer effect does not finish before Boneyard’s restored minion answers its prompt',async()=>{
  const g=world(),dryad=add(g,'Emberleaf Dryad',1,1,1);
  Object.assign(g.board[1][2].site!,{name:'Rubble',rubble:true,controller:null});
  g.decks[1].atlas=[{id:'boneyard',kind:'Site',name:'Boneyard',elements:[]}];g.cemetery[2]=[creature('Sinterfee')];
  let resume:(()=>void)|undefined, finished=false;
  await withModalQueueForTest(req=>{
    if(req.kind!=='single')throw Error(req.title);
    if(req.title==='Sinterfee')resume=()=>req.resolve(null);
    else req.resolve(req.options[0].value);
  },async()=>{
    const all=settleTriggeredWork(g,()=>handleUnitSummoned(g,1,dryad,creature(dryad.name))).then(()=>{finished=true;});
    await vi.waitFor(()=>expect(resume).toBeTypeOf('function'));
    expect(g.board[1][2].site?.name).toBe('Boneyard');expect(finished).toBe(false);
    resume!();await all;expect(finished).toBe(true);
  });
});
