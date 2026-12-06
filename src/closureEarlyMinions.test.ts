import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {activateCherubimShot,activateRiderAction,applyHoundsAuraForAll,availableMana,canSummonHere,
  courtesanControllerFor,damageUnit,endTurnForTest,fight,grantWard,handleUnitSummoned,killUnitDirect,mapRowToCard,
  moveAlongBasicMovementPath,moveUnitTo,normalizePoolRows,pendingMoveOptionsFor,playUnitFromHand,
  refreshUnitArtifactPassives,resolveMoveAndAttack,shootProjectile,startGameForTest,summonUnitCardAt,threshold,
  unitAbilityValueNow,unitCanCastElement,wardCount,withModalQueueForTest,
  type Card,type Game,type PlayerId,type Region,type Token} from './App';

type Minion=Extract<Card,{kind:'Unit'}>;
const rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
function card(name:string):Minion {
  const row=rows.find(r=>r.name===name), c=row&&mapRowToCard(row);
  if(c?.kind!=='Unit') throw Error(name); return c;
}
function realm(){
  const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',kind:'Avatar',element:'Air',code:'SORCERER',power:1,life:20});
  const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.turn=1;g.turnNumber=4;g.phase='Main';g.firstTurnSiteLock={1:false,2:false};
  g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={type:'Site',id:'s'+x+y,name:'Plain',controller:1,isWater:false,elements:['Earth','Fire','Air']};}));
  return g;
}
function put(g:Game,name:string,x=1,y=1,player:PlayerId=1,region:Region='surface'){
  const c=card(name),u={...c,kind:'Token',_srcCard:c,_ownerPid:player,id:'unit-'+c.id,x,y,player,region,
    damage:0,summonedThisTurn:false,tapped:false,carrying:[]} as Token&{_srcCard:Minion};
  g.board[y][x].units.push(u); return u;
}
function water(g:Game,x:number,y:number){Object.assign(g.board[y][x].site!,{isWater:true,elements:['Water','Earth','Air','Fire']});}
const all=(g:Game)=>g.board.flat().flatMap(c=>c.units);
const dest=(x:number,y:number,region:Region='surface')=>({x,y,region});
const options=(g:Game,u:Token)=>pendingMoveOptionsFor(g,u,u.player);
const summon=(g:Game,u:ReturnType<typeof put>)=>handleUnitSummoned(g,u.player,u,u._srcCard);
async function cast(g:Game,c:Minion,x=1,y=1,region:Region='surface'){
  g.handSpells[1].push(c);(g as any)._pendingUnitMode={pid:1,cardId:c.id,source:'hand',region};
  await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve(q.options.find(o=>o.value===region)?.value);},
    ()=>playUnitFromHand(g,1,x,y,region));
  return g.board[y][x].units.find(u=>(u as any)._srcCard?.id===c.id) as Token|undefined;
}

describe('printed bodies, cost and source identity',()=>{
  it.each([['Amazon Warriors',5,5],['Autumn Unicorn',3,4],['Bosk Troll',2,3],['Brown Bears',4,4]] as const)(
    '%s pays its printed cost, trades strikes and goes to its owner’s cemetery',async(name,cost,power)=>{
      const g=realm(),before=availableMana(g,1),c=card(name),u=await cast(g,c);
      expect(u,g.log.join('|')).toBeDefined();expect(availableMana(g,1)).toBe(before-cost);expect(g.handSpells[1]).not.toContain(c);
      const foe=put(g,'Bosk Troll',1,1,2);Object.assign(foe,{power,atk:power,def:power});
      fight(g,u!,[foe],true);expect(all(g)).not.toContain(u);expect(all(g)).not.toContain(foe);
      expect(g.cemetery[1].map(k=>k.id)).toContain(c.id);expect(g.cemetery[2].map(k=>k.id)).toContain(foe._srcCard.id);
    });
  it.each([[20,19,3],[20,20,5],[19,20,5]])('Black Knight pays the discount only when strictly ahead (%s vs %s)',async(mine,theirs,price)=>{
    const g=realm();water(g,2,2);water(g,2,1);g.avatars[1].life=mine;g.avatars[2].life=theirs;
    const before=availableMana(g,1);expect(await cast(g,card('Black Knight')),g.log.join('|')).toBeDefined();
    expect(availableMana(g,1)).toBe(before-price);
  });
  it.each([['Castle Servants','Air'],['Common Cottagers','Earth'],["Fisherman's Family",'Water']] as const)(
    '%s supplies threshold, not mana, to its current controller while unsilenced',(name,element)=>{
      const g=realm(),a=(pid:PlayerId)=>threshold(g,pid)[element]??0;
      const base=[a(1),a(2)],money=availableMana(g,1),u=put(g,name);
      expect([a(1),a(2)]).toEqual([base[0]+1,base[1]]);expect(availableMana(g,1)).toBe(money);
      u.player=2;expect([a(1),a(2)]).toEqual([base[0],base[1]+1]);(u as any)._jackPermanentSilence=true;
      expect([a(1),a(2)]).toEqual(base);
    });
});

describe('legal movement, spellcasting and projectile routes',()=>{
  it.each([['Coral-Reef Kelpie','underwater',true],['Croll Morlocks','underground',false],
    ['Dirium Fomorians','underwater',true],['Dirium Fomorians','underground',false]] as const)(
    '%s can move to the legal %s depth and return',(name,depth,wet)=>{
      const g=realm();if(wet)water(g,1,1);const u=put(g,name);
      expect(options(g,u)).toContainEqual(expect.objectContaining(dest(1,1,depth)));
      expect(options(g,u)).not.toContainEqual(expect.objectContaining(dest(1,1,wet?'underground':'underwater')));
      moveAlongBasicMovementPath(g,u,dest(1,1,depth));expect(u.region).toBe(depth);
      moveAlongBasicMovementPath(g,u,dest(1,1));expect(u.region).toBe('surface');
    });
  it.each([['Barging Barghest',2],['Croll Morlocks',1]] as const)('%s can step into void within its movement budget',(name,budget)=>{
    const g=realm(),u=put(g,name,0,1);g.board[1][1].site=null;g.board[1][2].site=null;g.board[1][3].site=null;
    expect(options(g,u)).toContainEqual(expect.objectContaining(dest(budget,1,'void')));
    expect(options(g,u)).not.toContainEqual(expect.objectContaining(dest(budget+1,1,'void')));
    moveAlongBasicMovementPath(g,u,dest(budget,1,'void'));expect(u).toMatchObject(dest(budget,1,'void'));
  });
  it('Cloud Spirit flies three diagonal steps but cannot take a fourth or enter void',()=>{
    const g=realm(),u=put(g,'Cloud Spirit',0,0);g.board[0][1].site=null;
    expect(options(g,u)).toContainEqual(expect.objectContaining(dest(3,3)));
    expect(options(g,u)).not.toContainEqual(expect.objectContaining(dest(4,3)));expect(options(g,u)).not.toContainEqual(expect.objectContaining(dest(1,0,'void')));
    moveAlongBasicMovementPath(g,u,dest(3,3));expect(u).toMatchObject(dest(3,3));
  });
  it.each([['Broomstick Witch',true],['Flaming Skull',false]] as const)('%s flies diagonally and respects its printed casting permission',(name,unrestricted)=>{
    const g=realm(),u=put(g,name);moveAlongBasicMovementPath(g,u,dest(2,2));expect(u).toMatchObject(dest(2,2));
    expect(unitCanCastElement(g,u,'Fire',{Fire:1})).toBe(true);expect(unitCanCastElement(g,u,'Water',{Water:1})).toBe(unrestricted);
    (u as any)._jackPermanentSilence=true;expect(unitCanCastElement(g,u,'Fire',{Fire:1})).toBe(false);
  });
  it('Drowned must be cast underwater, but a non-cast summon is not bound to that region',async()=>{
    const g=realm(),c=card('Drowned');water(g,1,1);water(g,1,2);
    expect(canSummonHere(g,1,1,1,'surface',c,{casting:true})).toBe(false);expect(canSummonHere(g,1,1,1,'surface',c)).toBe(true);
    const free=card('Drowned'),before=availableMana(g,1);expect(summonUnitCardAt(g,1,free,1,1,'surface',{summonSource:'effect'})).toMatchObject({region:'surface',_srcCard:{id:free.id}});expect(availableMana(g,1)).toBe(before);
    expect(canSummonHere(g,1,2,1,'underwater',c,{casting:true})).toBe(false);g.board[1][1].site!.controller=2;
    expect(canSummonHere(g,1,1,1,'underwater',c,{casting:true})).toBe(false);g.board[1][1].site!.controller=1;
    expect(await cast(g,c,1,1,'underwater'),g.log.join('|')).toMatchObject({region:'underwater'});
  });
  it('Belmotte Longbowmen strikes at one step but not two',async()=>{
    const g=realm(),u=put(g,'Belmotte Longbowmen',0,1),foe=put(g,'Amazon Warriors',2,1,2);
    await shootProjectile(g,1,u.id,'E');expect(foe.damage).toBe(0);expect(u.tapped).toBe(true);
    u.tapped=false;moveUnitTo(g,foe,1,1,'surface');await shootProjectile(g,1,u.id,'E');expect(foe.damage).toBe(3);
  });
  it('Cherubim gains Ward and shoots for a fixed four through multiple sites, without lethal strike bonuses',async()=>{
    const g=realm(),u=put(g,'Cherubim',0,1),foe=put(g,'Amazon Warriors',3,1,2);await summon(g,u);
    expect(wardCount(u)).toBe(1);damageUnit(g,u,1);expect(wardCount(u)).toBe(0);expect(u.damage).toBe(0);
    Object.assign(u,{power:9,atk:9,lethal:true});await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve('E');},
      async()=>expect(await activateCherubimShot(g,1,u.id)).toBe(true));
    expect(u.tapped).toBe(true);expect(all(g)).toContain(foe);expect(foe.damage).toBe(4);
    u.tapped=false;
    await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);(u as any)._jackPermanentSilence=true;q.resolve('E');},
      async()=>expect(await activateCherubimShot(g,1,u.id)).toBe(false));
    expect(u.tapped).toBe(false);expect(foe.damage).toBe(4);
  });
});

describe('entry, control, participation and turn boundaries',()=>{
  it.each(['Band of Thieves','Dead of Night Demon'])('%s keeps entry Stealth through later Silence and bypasses Defend once',async name=>{
    const g=realm(),u=put(g,name,0,1),foe=put(g,'Amazon Warriors',1,1,2),helper=put(g,'Brown Bears',1,2,2);await summon(g,u);
    expect(u.stealth).toBe(true);(u as any)._jackPermanentSilence=true;refreshUnitArtifactPassives(g,u);expect(u.stealth).toBe(true);
    await withModalQueueForTest(q=>{if(q.kind!=='confirm'||!q.title.includes('Confirm Attack'))throw Error(q.title);q.resolve(true);},
      ()=>resolveMoveAndAttack(g,1,u.id,dest(1,1),{preferredTargetUnitId:foe.id}));
    expect(foe.damage).toBe(u.power);expect(helper.tapped).toBe(false);expect(u.stealth).toBe(false);
    const silenced=put(g,name,0,2);(silenced as any)._jackPermanentSilence=true;await summon(g,silenced);expect(silenced.stealth).toBe(false);
  });
  it('Bane of Aventis takes only nearby Warded minions across a Globe seam and keeps them after their Ward breaks',async()=>{
    const g=realm(),u=put(g,'Bane of Aventis',0,1),edge=put(g,'Brown Bears',4,2,2),below=put(g,'Croll Morlocks',0,1,2,'underground'),
      far=put(g,'Amazon Warriors',2,1,2),bare=put(g,'Bosk Troll',1,1,2);[edge,below,far].forEach(m=>grantWard(m,1,g));
    g.artifacts.push({id:'globe',kind:'Artifact',name:'Magellan Globe',owner:1,player:1,x:1,y:1,region:'surface'});
    await summon(g,u);expect([edge.player,below.player,far.player,bare.player]).toEqual([1,2,2,2]);
    damageUnit(g,edge,2);expect(wardCount(edge)).toBe(0);killUnitDirect(g,u);expect(edge.player).toBe(1);
    killUnitDirect(g,edge);expect(g.cemetery[2].map(c=>c.id)).toContain(edge._srcCard.id);
  });
  it('Bladderblimp counts nearby holdings across the Globe, excludes incompatible depths and inflicts life loss through Ward',()=>{
    const g=realm();g.board.flat().forEach(cell=>{cell.site!.controller=null;});
    const u=put(g,'Bladderblimp',0,1,1,'underground');g.board[1][0].site!.controller=1;g.board[2][4].site!.controller=2;
    g.artifacts.push({id:'vestments',kind:'Artifact',name:'All-terrain Vestments',owner:1,player:1,x:0,y:1,region:'underground',carriedBy:u.id});u.carrying.push('vestments');
    water(g,1,1);g.board[1][1].site!.controller=1;g.board[1][3].site!.controller=2;
    g.artifacts.push({id:'globe',kind:'Artifact',name:'Magellan Globe',owner:1,player:1,x:0,y:0,region:'surface'});
    grantWard(g.avatars[2],1,g);killUnitDirect(g,u);
    expect([g.avatars[1].life,g.avatars[2].life,wardCount(g.avatars[2])]).toEqual([19,19,1]);
  });
  it('Cemetery Rats mills the first two physical spells without drawing and handles a short book',async()=>{
    const g=realm(),u=put(g,'Cemetery Rats'),a=card('Brown Bears'),b=card('Bosk Troll'),c=card('Cloud Spirit');g.decks[1].spellbook=[a,b,c];
    await summon(g,u);expect(g.decks[1].spellbook).toEqual([c]);expect(g.cemetery[1].map(k=>k.id).sort()).toEqual([a.id,b.id].sort());
    await summon(g,put(g,'Cemetery Rats'));expect(g.decks[1].spellbook).toHaveLength(0);expect(g.cemetery[1].map(k=>k.id)).toContain(c.id);
    expect(g.handSpells[1]).toHaveLength(0);
  });
  it('Courtesan Thaïs hands each next turn to the previous player, never the current or following turn',async()=>{
    const g=realm(),u=put(g,'Courtesan Thaïs');await summon(g,u);expect(courtesanControllerFor(g,1)).toBe(1);
    for(const [owner,controller] of [[2,1],[1,2],[2,2],[1,1]] as const){
      g.phase='Main';endTurnForTest(g);expect([g.turn,courtesanControllerFor(g,owner)]).toEqual([owner,controller]);
    }
  });
  it('Avenging Angel tracks the last completed enemy turn through an off-turn summon, artifact refresh and control change',async()=>{
    const g=realm();g.turn=2;g.turnNumber=5;const ally=put(g,'Bosk Troll');killUnitDirect(g,ally);
    const u=put(g,'Avenging Angel');await summon(g,u);
    const powers=()=>['charge','lethal'].map(k=>unitAbilityValueNow(g,u,k as 'charge'|'lethal'));
    expect(powers()).toEqual([0,0]);g.phase='Main';endTurnForTest(g);expect(g.turn).toBe(1);
    killUnitDirect(g,put(g,'Brown Bears'));refreshUnitArtifactPassives(g,u);expect(powers()).toEqual([1,1]);
    u.player=2;expect(powers()).toEqual([0,0]);u.player=1;
    const foe=put(g,'Amazon Warriors',1,1,2);fight(g,u,[foe],true);expect(all(g)).not.toContain(foe);
    const off=put(g,'Avenging Angel');g.phase='Main';endTurnForTest(g);await summon(g,off);expect(g.turn).toBe(2);
    expect(unitAbilityValueNow(g,off,'lethal')).toBe(1);
    off.player=1;g.phase='Main';endTurnForTest(g);expect(unitAbilityValueNow(g,off,'lethal')).toBe(0);
  });
  it('Beast of Burden carries multiple allied minions in its own region, as individually reachable board units',async()=>{
    const g=realm(),u=put(g,'Beast of Burden'),a=put(g,'Brown Bears'),b=put(g,'Bosk Troll'),below=put(g,'Croll Morlocks',1,1,1,'underground'),enemy=put(g,'Amazon Warriors',1,1,2);
    await withModalQueueForTest(q=>{if(q.kind!=='multi')throw Error(q.title);
      expect(q.options.map(o=>o.value).sort()).toEqual([a.id,b.id].sort());q.resolve([a.id,b.id]);},
      async()=>expect(await activateRiderAction(g,1,u.id,'pickup')).toBe(true));
    moveUnitTo(g,u,2,1,'surface');for(const rider of [a,b])expect(g.board[1][2].units.filter(v=>v.id===rider.id)).toEqual([rider]);
    expect(g.board[1][1].units).toEqual(expect.arrayContaining([below,enemy]));
    await withModalQueueForTest(q=>{if(q.kind!=='multi')throw Error(q.title);q.resolve([a.id]);},async()=>expect(await activateRiderAction(g,1,u.id,'drop')).toBe(true));
    moveUnitTo(g,u,3,1,'surface');expect(a.x).toBe(2);expect(b.x).toBe(3);
  });
  it.each([true,false])('Lumbering Giant is not offered for an intercept or defense (abstain=%s)',async abstain=>{
    const g=realm(),attacker=put(g,'Brown Bears',0,1),giant=put(g,'Lumbering Giant',1,1,2),target=abstain?null:put(g,'Amazon Warriors',1,1,2);applyHoundsAuraForAll(g);
    await withModalQueueForTest(q=>{if(q.kind!=='confirm'||!q.title.includes('Confirm Attack'))throw Error(q.title);q.resolve(true);},
      ()=>resolveMoveAndAttack(g,1,attacker.id,dest(1,1),{skipAttack:abstain,preferredTargetUnitId:target?.id}));
    expect(attacker.x).toBe(1);expect(giant.tapped).toBe(false);expect(giant.damage).toBe(0);if(target)expect(target.damage).toBe(4);
  });
  it('Beast of Burden transports a loaded mount without claiming its passenger directly',async()=>{
    const g=realm(),beast=put(g,'Beast of Burden'),horse=put(g,'Fine Courser'),friend=put(g,'Brown Bears');
    await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve(friend.id);},async()=>expect(await activateRiderAction(g,1,horse.id,'pickup')).toBe(true));
    await withModalQueueForTest(q=>{if(q.kind!=='multi')throw Error(q.title);expect(q.options.map(o=>o.value)).toEqual([horse.id]);q.resolve([horse.id]);},
      async()=>expect(await activateRiderAction(g,1,beast.id,'pickup')).toBe(true));
    moveUnitTo(g,beast,2,1,'surface');
    expect(g.board[1][2].units).toEqual(expect.arrayContaining([beast,horse,friend]));expect((friend as any)._ridingUnitId).toBe(horse.id);
    killUnitDirect(g,beast);moveUnitTo(g,horse,3,1,'surface');expect(g.board[1][3].units).toEqual(expect.arrayContaining([horse,friend]));
  });
});
