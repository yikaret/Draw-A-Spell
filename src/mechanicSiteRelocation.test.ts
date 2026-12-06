import { describe, expect, it } from 'vitest';
import {
  activateCloudCity, applyFloodplainFlood, availableMana, destroyArtifact, grantWard, handleUnitSummoned, resolveAshOfEffort, resolveReleasedMinionGenesis, resolvePendingPlayOnCell, threshold,
  activateRiderAction, beginCastFromHand, beginTurnForTest, isMinionDisabledHere, killUnitDirect, moveArtifactOnBoard, moveUnitTo, neighborsFor, siteCannotBeChanged, startGameForTest, swapSitesForLandslide, unitAbilityValueNow, withModalQueueForTest,
  type Artifact, type Card, type Game, type Region, type Site, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function realm() {
  const av = (id: string): Extract<Card,{kind:'Avatar'}> => ({id, name:'Sorcerer', kind:'Avatar', element:'Air', life:20, power:1, code:'SORCERER'});
  const g = startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}}, decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.turn=1; g.turnNumber=3; g.phase='Main'; g.firstTurnSiteLock = {1:false,2:false};
  for (const [y,row] of g.board.entries()) for (const [x,cell] of row.entries()) {
    cell.site = {id:`land-${x}-${y}`,type:'Site',name:'Valley',controller:1,elements:['Air'],isWater:false};
  }
  return g;
}
function token(g:Game, name:string, x:number, y:number, region:Region='surface'):Token {
  const u:Token={id:name,name,kind:'Token',power:5,player:1,x,y,region,element:'Earth',damage:0,carrying:[],tapped:false,
    burrowing:region==='underground',voidwalk:region==='void'};
  g.board[y][x].units.push(u);
  return u;
}
function physical(u:Token):Extract<Card,{kind:'Unit'}> {
  return {id:u.id+'-card',name:u.name,kind:'Unit',power:u.power,cost:2,element:'Earth',threshold:{},spellcaster:undefined};
}
function aura(g:Game, name:string,x:number,y:number,shape:'single'|'2x2') {
  g.auras.push({id:name,name,kind:'Aura',player:1,element:'Earth',cost:1,threshold:{},anchor:{x,y},shape,effect:{}});
  g.board[y][x].auraIds.push(name);
  return g.auras[g.auras.length-1];
}
function artifact(g:Game,name:string,x:number,y:number,region:Region) {
  const a:Artifact={id:name,name,kind:'Artifact',owner:1,player:1,x,y,region};
  g.artifacts.push(a); g.board[y][x].artifacts.push(a);
  return a;
}

async function conjureCage(g:Game,x=1,y=1){
  const c:Extract<Card,{kind:'ArtifactCard'}>={id:'the-cage',kind:'ArtifactCard',name:'Cage of Sidrak',cost:0,element:'Earth',subTypes:['Monument']};
  g.handSpells[1].push(c);
  await withModalQueueForTest(req=>{if(req.kind==='confirm')req.resolve(true);else if(req.kind==='single')req.resolve(req.options[0].value);},async()=>{
    await beginCastFromHand(g,1,c.id);await resolvePendingPlayOnCell(g,x,y);
  });
  const art=g.artifacts.find(a=>a.name===c.name);expect(art).toBeDefined();return art!;
}
describe('Cage of Sidrak holds actual minions, with teleport-only escape',()=>{
  it('conjures globally across regions without targeting, compares split power, and keeps prisoners tapped through refresh',async()=>{
    const g=realm(), a=token(g,'Buried prisoner',3,1,'underground'), enemy=token(g,'Warded enemy',4,1), strong=token(g,'Split power',1,1);
    enemy.player=2;enemy.power=1;enemy.stealth=true;grantWard(enemy,1,g);
    a.power=2;strong.atk=1;strong.def=7;strong.power=4;
    const cage=await conjureCage(g);
    for(const u of [a,enemy])expect([u.x,u.y,u.region,u.tapped,isMinionDisabledHere(g,u)]).toEqual([1,1,'surface',true,true]);
    // Disable removes marks once imprisoned; Ward never prevents the non-targeting teleport.
    expect(g.log.some(line=>/ward.*protect.*from.*cage/i.test(line))).toBe(false);expect(isMinionDisabledHere(g,strong)).toBe(false);
    beginTurnForTest(g);expect(a.tapped).toBe(true);
    expect(moveUnitTo(g,a,3,1,'surface',{sourcePlayer:2,sourceMagic:true})).toBe(false);
    moveArtifactOnBoard(g,cage,3,1,'surface');expect([enemy.x,a.x]).toEqual([3,3]);
    expect(moveUnitTo(g,enemy,4,2,'surface',{sourcePlayer:1,sourceMagic:true,teleport:true})).toBe(true);
    expect(isMinionDisabledHere(g,enemy)).toBe(false);
    expect(destroyArtifact(g,cage)).toBe(true);expect(isMinionDisabledHere(g,a)).toBe(false);
  });
  it('the incoming minion in a Swap inherits imprisonment even if stronger than the Genesis limit',async()=>{
    const g=realm(), weak=token(g,'Departing soldier',2,1), fresh=token(g,'Fresh soldier',3,1);
    weak.power=2;fresh.power=6;
    await conjureCage(g);
    const s:Extract<Card,{kind:'Spell'}>={id:'swap',name:'Swap',kind:'Spell',element:'Water',cost:0,threshold:{}};
    g.handSpells[1].push(s);
    await withModalQueueForTest(req=>{
      if(req.kind==='confirm')req.resolve(true);
      if(req.kind==='single')req.resolve((req.options.find(o=>o.label.includes('Departing soldier'))??req.options.find(o=>o.label.includes('Fresh soldier'))??req.options[0]).value);
    },async()=>{await beginCastFromHand(g,1,s.id);await resolvePendingPlayOnCell(g,3,1);});
    expect([weak.x,isMinionDisabledHere(g,weak),fresh.x,fresh.tapped,isMinionDisabledHere(g,fresh)]).toEqual([3,false,1,true,true]);
  });
  it('a Cage entering silenced never retrospectively fires its Genesis when moved',async()=>{
    const g=realm(), weak=token(g,'Weak',3,1);weak.power=2;
    aura(g,'Acid Rain',1,1,'single').effect={silenceSitesArtifacts:true};
    const cage=await conjureCage(g);g.auras=[];
    moveArtifactOnBoard(g,cage,2,2,'surface');
    expect([weak.x,weak.y,weak.tapped,isMinionDisabledHere(g,weak)]).toEqual([3,1,false,false]);
  });
});

describe('modified Pick Up and Drop keep riders in the realm',()=>{
  it('Fine Courser can carry its allied avatar, distinguishes depth, and never taps or sickens a rider',async()=>{
    const g=realm(), av=g.avatars[1], mount=token(g,'Fine Courser',av.x,av.y), buried=token(g,'Digger',av.x,av.y,'underground');
    const x=av.x, y=av.y;
    await withModalQueueForTest(req=>{if(req.kind==='single'){
      expect(req.pid).toBe(1);expect(req.options.map(o=>o.value)).not.toContain(buried.id);req.resolve(av.id);
    }},async()=>{expect(await activateRiderAction(g,1,mount.id,'pickup')).toBe(true);});
    expect(moveUnitTo(g,mount,x-1,y,'surface')).toBe(true);
    expect([av.x,av.y,av.tapped]).toEqual([x-1,y,false]);
    expect(moveUnitTo(g,av,x-1,y-1,'surface')).toBe(true);
    expect(moveUnitTo(g,mount,x,y,'surface')).toBe(true);expect(av.y).toBe(y-1);
    expect(await activateRiderAction(g,1,mount.id,'pickup')).toBe(false);
  });
  it('a rider remains targetable and takes its own first step with Voidwalk granted by its mount',async()=>{
    const g=realm(), mount=token(g,'Fine Courser',1,1), rider=token(g,'Bosk Troll',1,1);
    mount.voidwalk=true;g.board[1][2].site=null;rider.summonedThisTurn=false;
    await withModalQueueForTest(req=>{if(req.kind==='single')req.resolve(rider.id);},async()=>{await activateRiderAction(g,1,mount.id,'pickup');});
    expect(moveUnitTo(g,mount,2,1,'void')).toBe(true);expect(g.board[1][2].units).toContain(rider);
    expect([rider.tapped,rider.summonedThisTurn,unitAbilityValueNow(g,rider,'voidwalk')]).toEqual([false,false,1]);
    expect(neighborsFor(rider,g)).toContainEqual({x:3,y:1,region:'surface'});
    expect(moveUnitTo(g,rider,3,1,'surface')).toBe(true);expect(unitAbilityValueNow(g,rider,'voidwalk')).toBe(0);
  });
  it('an independently prohibited rider stays behind when the Courser enters Gnome Hollows',async()=>{
    const g=realm(), mount=token(g,'Fine Courser',1,1), rider=token(g,'Bosk Troll',1,1);
    mount.power=2;g.board[1][2].site!.name='Gnome Hollows';
    await withModalQueueForTest(req=>{if(req.kind==='single')req.resolve(rider.id);},async()=>{await activateRiderAction(g,1,mount.id,'pickup');});
    expect(moveUnitTo(g,mount,2,1,'surface')).toBe(true);expect(rider.x).toBe(1);
    expect(await activateRiderAction(g,1,mount.id,'drop')).toBe(false);
  });
  it('one modified Pick Up and Drop can include equipment as well as the chosen rider',async()=>{
    const g=realm(),horse=token(g,'Fine Courser',1,1),ride=token(g,'Rider',1,1),art=artifact(g,'Bronze Spear',1,1,'surface');
    const choose=(op:'pickup'|'drop')=>withModalQueueForTest(r=>{if(r.kind==='single')r.resolve(ride.id);if(r.kind==='multi')r.resolve([art.id]);},
      async()=>activateRiderAction(g,1,horse.id,op));
    expect(await choose('pickup')).toBe(true);expect(art.carriedBy).toBe(horse.id);expect(horse.interactedThisTurn).toBeFalsy();
    expect(await choose('drop')).toBe(true);expect(art.carriedBy).toBeFalsy();expect(horse.interactedThisTurn).toBeFalsy();
    expect(await activateRiderAction(g,1,horse.id,'pickup')).toBe(false);
  });
  it('conferred Airborne is not used for a second diagonal after the rider separates',async()=>{
    const g=realm(),horse=token(g,'Fine Courser',0,0),rider=token(g,'Swift rider',0,0);horse.airborne=true;rider.movementPlus=1;
    await withModalQueueForTest(r=>{if(r.kind==='single')r.resolve(rider.id);},async()=>{await activateRiderAction(g,1,horse.id,'pickup');});
    const moves=neighborsFor(rider,g);
    expect(moves).toContainEqual({x:1,y:1,region:'surface'});expect(moves).not.toContainEqual({x:2,y:2,region:'surface'});
  });
  it('Bodach can take several weaker enemies from adjacent locations, including here; strength is checked only on pickup',async()=>{
    const g=realm(), b=token(g,'Bodach Bogeyman',1,1);b.power=4;
    const here=token(g,'First',1,1),near=token(g,'Second',2,1),strong=token(g,'Strong',1,2),lower=token(g,'Below',1,1,'underground');
    for(const u of [here,near,strong,lower]){u.player=2;u.power=u===strong?4:1;}
    await withModalQueueForTest(req=>{if(req.kind==='multi'){
      expect(req.options.map(o=>o.value).sort()).toEqual([here.id,near.id]);req.resolve([here.id,near.id]);
    }},async()=>{expect(await activateRiderAction(g,1,b.id,'pickup')).toBe(true);});
    expect([near.x,isMinionDisabledHere(g,here),isMinionDisabledHere(g,near)]).toEqual([1,true,true]);
    b.power=1;near.power=4;
    expect(moveUnitTo(g,b,1,2,'surface')).toBe(true);expect([near.y,here.y]).toEqual([2,2]);
    Object.assign(g,{_tempSilencedUnits:{[b.id]:g.turnNumber}});
    expect(isMinionDisabledHere(g,near)).toBe(false);expect(isMinionDisabledHere(g,here)).toBe(false);
    delete (g as any)._tempSilencedUnits;
    expect(moveUnitTo(g,b,1,1,'surface')).toBe(true);expect([near.y,here.y]).toEqual([2,2]);
  });
  it('Bodach uses ordinary Drop here, not a remote throw; carrier death releases the remaining riders',async()=>{
    const g=realm(), b=token(g,'Bodach Bogeyman',1,1), a=token(g,'First',1,2), z=token(g,'Second',2,1);
    for(const u of [a,z]){u.player=2;u.power=1;}
    await withModalQueueForTest(req=>{if(req.kind==='multi')req.resolve([a.id,z.id]);},async()=>{await activateRiderAction(g,1,b.id,'pickup');});
    await withModalQueueForTest(req=>{if(req.kind==='multi')req.resolve([a.id]);else throw Error('No adjacent Drop in the current oracle');},async()=>{expect(await activateRiderAction(g,1,b.id,'drop')).toBe(true);});
    expect([a.x,a.y,a.tapped,!!a.summonedThisTurn,isMinionDisabledHere(g,a),isMinionDisabledHere(g,z)]).toEqual([1,1,false,false,false,true]);
    killUnitDirect(g,b);
    expect(g.board[1][1].units.filter(u=>u.id===z.id)).toHaveLength(1);expect(isMinionDisabledHere(g,z)).toBe(false);
  });
});

describe('Endless Fence protects actual contiguous land, not the whole realm',()=>{
  it('bars voluntary and forced entry from void across a Rubble bridge; water disconnects the span',()=>{
    const g=realm(); for(const row of g.board)for(const c of row)c.site=null;
    for(const [x,name] of ['Endless Fence','Rubble','Valley'].entries()) g.board[1][x].site={
      id:name,name,controller:1,type:'Site',elements:[],isWater:false,rubble:name==='Rubble'};
    const v=token(g,'Voidwalker',3,1,'void'); v.burrowing=true;
    expect(neighborsFor(v,g)).not.toContainEqual({x:2,y:1,region:'surface'});
    expect(moveUnitTo(g,v,2,1,'underground',{teleport:true})).toBe(false);
    g.board[1][1].site!.isWater=true;
    expect(neighborsFor(v,g)).toContainEqual({x:2,y:1,region:'surface'});
    expect(moveUnitTo(g,v,2,1,'underground',{teleport:true})).toBe(true);
  });
  it('respects silence, ignores movement within the span, and follows a Globe edge connection',()=>{
    const g=realm(); for(const row of g.board)for(const c of row)c.site=null;
    const land=(name:string):Site=>({id:name,name,type:'Site',controller:1,elements:[],isWater:false});
    g.board[1][0].site=land('Endless Fence');g.board[1][g.width-1].site=land('Valley');
    const v=token(g,'Voidwalker',g.width-2,1,'void');
    const globe=artifact(g,'Magellan Globe',0,1,'surface');
    expect(moveUnitTo(g,v,g.width-1,1,'surface',{teleport:true})).toBe(false);
    g.board[1][v.x].site=land('The Void');
    expect(moveUnitTo(g,v,g.width-1,1,'surface',{teleport:true})).toBe(true);
    g.board[1][v.x-1].site=null;
    expect(moveUnitTo(g,v,v.x-1,1,'void')).toBe(true);
    aura(g,'Acid Rain',0,1,'single').effect={silenceSitesArtifacts:true}; expect(globe.id).toBeTruthy();
    expect(moveUnitTo(g,v,g.width-1,1,'surface',{teleport:true})).toBe(true);
  });
});

describe('carrying a location is not a move by its occupants',()=>{
  it('resolves a mandatory Atlas Wanderers Genesis in its controller’s seat; both depths travel, oversized bodies stay',async()=>{
    const g=realm(), source=g.board[1][1].site!, dest=g.board[1][2].site!;
    const w=token(g,'Atlas Wanderers',1,1,'underground');
    const surface=token(g,'Foot Soldier',2,1), giant=token(g,'Mountain Giant',1,1);
    surface.tapped=true;
    giant.size2x2=true;
    Object.assign(giant,{_multiTileLocations:[{x:1,y:1,region:'surface'},{x:2,y:1,region:'surface'},{x:1,y:2,region:'surface'},{x:2,y:2,region:'surface'}]});
    const buried=artifact(g,'Buried equipment',1,1,'underground');
    const one=aura(g,'Single',1,1,'single'), four=aura(g,'Wide',1,1,'2x2');
    await withModalQueueForTest(req=>{if(req.kind==='single'){
      expect(req.pid).toBe(1); expect(req.allowCancel).toBe(false); req.resolve(dest.id);
    }}, async()=>{await handleUnitSummoned(g,1,w,physical(w));});
    expect(g.board[1][2].site).toBe(source); expect(g.board[1][1].site).toBe(dest);
    expect([w.x,w.region,surface.x,surface.tapped,giant.x,giant.y]).toEqual([2,'underground',1,true,1,1]);
    expect([buried.x,buried.region,one.anchor.x,four.anchor.x]).toEqual([2,'underground',2,1]);
    expect(g.board[1][2].auraIds).toContain(one.id); expect(g.board[1][1].auraIds).not.toContain(one.id);
  });
  it('does not exchange a newly substituted site while the Genesis choice is open',async()=>{
    const g=realm(), w=token(g,'Atlas Wanderers',1,1), home=g.board[1][1].site!, prev=g.board[1][2].site!;
    await withModalQueueForTest(req=>{if(req.kind==='single'){g.board[1][2].site={...prev,id:'replacement'};req.resolve(prev.id);}},
      async()=>{await handleUnitSummoned(g,1,w,physical(w));});
    expect(g.board[1][1].site).toBe(home);
  });
  it('flies to an occupied void, carrying the subsurface, keeping an oversized avatar fixed, and banning The Void site',async()=>{
    const g=realm(), city=g.board[1][1].site!;
    city.name='Cloud City'; g.board[1][2].site=null; g.board[0][1].site!.name='The Void';
    const walker=token(g,'Voidwalker',2,1,'void'), digger=token(g,'Digger',1,1,'underground');
    const av=g.avatars[1];
    for(const row of g.board) for(const cell of row) cell.units=cell.units.filter(u=>u.id!==av.id);
    Object.assign(av,{x:1,y:1,region:'surface',_rackTiles:[{x:1,y:1,region:'surface'},{x:1,y:2,region:'surface'}]});
    g.board[1][1].units.push(av);
    const a=aura(g,'Single',1,1,'single'), big=aura(g,'Wide',1,1,'2x2');
    expect(await activateCloudCity(g,2,1,1)).toBe(false);
    expect(await activateCloudCity(g,1,1,1)).toBe(true);
    expect(g.board[1][2].site).toBe(city); expect(g.board[1][1].site).toBeNull();
    expect([walker.region,digger.x,digger.region,a.anchor.x,big.anchor.x,av.x,av.region]).toEqual(['surface',2,'underground',2,1,1,'void']);
    expect(await activateCloudCity(g,1,2,1)).toBe(false);
    g.turnNumber++; g.board[1][1].site={...city,id:'occupied',name:'Valley'};
    expect(await activateCloudCity(g,1,2,1)).toBe(false);
  });
  it('moves a Megamoeba pseudopod with a site while leaving the rest of the footprint on its original sites',async()=>{
    const g=realm(), city=g.board[1][1].site!; city.name='Cloud City'; g.board[1][2].site=null;
    const mega=token(g,'Megamoeba',1,1);
    (mega as any)._multiTileLocations=[{x:1,y:1,region:'surface'},{x:1,y:2,region:'surface'}]; g.board[2][1].units.push(mega);
    expect(await activateCloudCity(g,1,1,1)).toBe(true);
    expect((mega as any)._multiTileLocations).toEqual([{x:2,y:1,region:'surface'},{x:1,y:2,region:'surface'}]);
    expect(g.board[2][1].units).toContain(mega); expect(g.board[1][1].units).not.toContain(mega);
  });
  it('leaves Cloud City untapped and in place if its flight would consume the last void beside an Edge',async()=>{
    const g=realm(), city=g.board[1][1].site!, edge=g.board[1][3].site!;
    city.name='Cloud City'; edge.name='Edge of the World'; g.board[1][2].site=null;
    expect(await activateCloudCity(g,1,1,1)).toBe(false); expect(city.cloudCityUsedTurn).toBeUndefined();
    expect(g.board[1][1].site).toBe(city);
  });
  it('allows flight when the site vacated by Cloud City will keep Edge adjacent to void',async()=>{
    const g=realm(), city=g.board[1][1].site!, edge=g.board[1][2].site!;
    city.name='Cloud City'; edge.name='Edge of the World'; g.board[0][2].site=null;
    expect(await activateCloudCity(g,1,1,1)).toBe(true);
  });
});
describe('live site protection',()=>{
  it.each([false,true])('Sow the Earth stays in the realm, only spending its Atlas top on a legal placement (Edge=%s)',async edge=>{
    const g=realm();
    g.board[1][2].site=null;
    if(edge)g.board[1][3].site!.name='Edge of the World';
    const top:Extract<Card,{kind:'Site'}>={id:'tower',name:'Lone Tower',elements:['Earth'],kind:'Site',siteGenesis:'TOWER_SINGLETON'};
    g.decks[1].atlas=[top];
    const cast:Extract<Card,{kind:'AuraCard'}>={kind:'AuraCard',id:'sow',name:'Sow the Earth',cost:0,threshold:{},element:'Earth'};
    g.handSpells[1]=[cast]; (g as any)._pendingPlay={pid:1,cardId:cast.id};
    const before=availableMana(g,1);
    await withModalQueueForTest(req=>{if(req.kind==='confirm')req.resolve(true);},async()=>await resolvePendingPlayOnCell(g,2,1));
    expect(g.auras.some(a=>a.name===cast.name)).toBe(true);
    expect(g.cemetery[1].some(c=>c.id===cast.id)).toBe(false);
    if(edge) {expect(g.decks[1].atlas[0]).toBe(top);expect(g.board[1][2].site).toBeNull();}
    else {expect(g.decks[1].atlas).toHaveLength(0); expect(availableMana(g,1)-before).toBe(4); expect(threshold(g,1).Earth).toBe(2);}
  });
  it('a formerly silenced Edge destroys itself once when Smokestacks moves away from its surrounded site',()=>{
    const g=realm(), edge=g.board[1][0].site!;
    edge.name='Edge of the World'; (edge as any)._srcCard={id:'original-edge',kind:'Site',name:edge.name,elements:[]};
    g.board[1][1].site!.name='Smokestacks of Gnaak';
    expect(swapSitesForLandslide(g,1,1,2,1)).toBe(true);
    expect(g.board[1][0].site?.rubble).toBe(true);
    expect(g.cemetery[1].filter(c=>c.id==='original-edge')).toHaveLength(1);
  });
  it('can dispel one Globe but not the last one maintaining the only adjacent void',()=>{
    const g=realm();
    g.board[1][0].site!.name='Edge of the World'; g.board[1][4].site=null;
    const a=artifact(g,'Magellan Globe',1,2,'surface'), b=artifact(g,'Magellan Globe',1,2,'surface'); b.id='other-globe';
    expect(destroyArtifact(g,a,{sourceMagic:true})).toBe(true);
    expect(destroyArtifact(g,b,{sourceMagic:true})).toBe(false);
    expect(g.artifacts).toContain(b);
    g.board[0][0].site=null;
    expect(destroyArtifact(g,b,{sourceMagic:true})).toBe(true);
  });
  it('blocks relocation, destruction and modification with a buried Knocker, then stops immediately under Silence',async()=>{
    const g=realm(), s=g.board[1][1].site!, knocker=token(g,'Bluecap Knockers',1,1,'underground');
    token(g,'Allied surface minion',1,1);
    g.board[1][2].site!.name='Floodplain';
    expect(s.bedrock).toBeUndefined(); expect(siteCannotBeChanged(g,s)).toBe(true);
    expect(swapSitesForLandslide(g,1,1,2,1)).toBe(false);
    expect(applyFloodplainFlood(g,1,{x:2,y:1},{x:1,y:1})).toBe(false);
    expect(grantWard(s,1,g)).toBe(0);
    const cast=()=>runSpell(g,1,{name:'Raze'},{kind:'click',x:1,y:1});
    await cast(); expect(g.board[1][1].site).toBe(s);
    (g as any)._tempSilencedUnits={[knocker.id]:g.turnNumber};
    expect(siteCannotBeChanged(g,s)).toBe(false);
    await cast(); expect(g.board[1][1].site?.rubble).toBe(true);
  });
  it('sacrifice can still destroy the protected site',()=>{
    const g=realm(); token(g,'Bluecap Knockers',1,1,'underground');
    expect(resolveAshOfEffort(g,1,1,1)).toBe(true); expect(g.board[1][1].site?.rubble).toBe(true);
  });
});
describe('Dryad plays the real top site with the site’s own entry profile',()=>{
  it('holds a destroyed Golem outside all zones through its mandatory site choice, even from underground',async()=>{
    const g=realm(), art=artifact(g,'Clay Golem',1,1,'underground');
    art.player=2; (art as any)._srcCard={id:'physical-clay',kind:'ArtifactCard',name:'Clay Golem',cost:2};
    g.board[1][2].site=null; g.board[0][1].site=null;
    const top:Extract<Card,{kind:'Site'}>={id:'top',kind:'Site',name:'Postern Gate',elements:[]};
    g.decks[2].atlas=[top];
    await withModalQueueForTest(req=>{
      if(req.kind==='single'){
        expect(req.pid).toBe(2); expect(req.allowCancel).toBe(false);
        expect(g.decks[2].atlas[0]).toBe(top); expect(g.artifacts).not.toContain(art);
        expect(g.cemetery[1].some(c=>c.id==='physical-clay')).toBe(false);
        req.resolve('2,1');
      }
    },async()=>{
      expect(destroyArtifact(g,art)).toBe(true);
      for(let i=0;i<15;i++)await Promise.resolve();
      expect(g.board[1][2].site).toMatchObject({name:'Postern Gate',controller:1,_ownerPid:2});
      expect(g.cemetery[1].filter(c=>c.id==='physical-clay')).toHaveLength(1);
    });
  });
  it.each(['banished','return','none','silence'] as const)('Golem never resolves Deathrite on %s',async mode=>{
    const g=realm(), art=artifact(g,'Clay Golem',1,1,'surface'); g.board[1][2].site=null;
    g.decks[1].atlas=[{id:'top',kind:'Site',name:'Village',elements:[]}];
    if(mode==='silence') {
      aura(g,'Acid Rain',1,1,'single').effect={silenceSitesArtifacts:true};
    }
    expect(destroyArtifact(g,art,mode==='return'?{destination:'none',returnsToHand:true}:mode==='silence'?{}:{destination:mode})).toBe(true);
    for(let i=0;i<8;i++)await Promise.resolve();
    expect(g.decks[1].atlas[0]?.id).toBe('top'); expect(g.board[1][2].site).toBeNull();
  });
  it('plays a physical Postern Gate under the other player’s control',async()=>{
    const g=realm(), dryad=token(g,'Emberleaf Dryad',1,1);
    Object.assign(g.board[1][2].site!,{rubble:true,name:'Rubble',controller:null});
    g.decks[1].atlas=[{id:'gate',kind:'Site',name:'Postern Gate',elements:[]}];
    await resolveReleasedMinionGenesis(g,dryad,async()=> '2,1');
    expect(g.board[1][2].site).toMatchObject({name:'Postern Gate',controller:2,_srcCard:{id:'gate'},_ownerPid:1});
    expect(g.decks[1].atlas).toHaveLength(0);
  });
  it('tests legality for the copied site, and keeps the real Mirror Realm in the Atlas until the choice resolves',async()=>{
    const g=realm(), dryad=token(g,'Emberleaf Dryad',1,1);
    Object.assign(g.board[1][2].site!,{rubble:true,name:'Rubble',controller:null});
    const edge:Site=g.board[1][3].site!; edge.name='Edge of the World'; (edge as any)._sinterfeeSilenced=true;
    const gate=g.board[0][2].site!;gate.name='Postern Gate';
    const top:Extract<Card,{kind:'Site'}>={id:'mirror',kind:'Site',name:'Mirror Realm',elements:[]};
    g.decks[1].atlas=[top];
    await resolveReleasedMinionGenesis(g,dryad,async(_pid,req)=>{
      if(req.title!=='Mirror Realm')return '2,1';
      expect(g.decks[1].atlas[0]).toBe(top);
      expect(req.options.some(c=>c.value===edge.id)).toBe(false);return gate.id;
    });
    expect(g.board[1][2].site).toMatchObject({name:'Postern Gate',controller:2,_srcCard:{id:'mirror'}});
  });
});
