import {readFileSync} from 'node:fs';
import {beforeAll,expect,it,vi} from 'vitest';
import {activateDragonText,availableMana,damageUnit,endTurnForTest,fetchLocalPool,gainMana,invokeDragonlord,moveUnitTo,
 playUnitFromHand,processVatnDraconisAtEndOfTurn,processXeraphineKonrulAtEndOfTurn,resolveDraconianBonekiteBurst,
 startGameWithConfig,strikeDamagePlus,withModalQueueForTest, type Card,type Game,type Token} from './App';
let pool:Card[]=[];
beforeAll(async()=>{const json=readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8');
 vi.stubGlobal('fetch',async()=>new Response(json));try{pool=await fetchLocalPool();}finally{vi.unstubAllGlobals();}});
function setup(name:string){
 const avatar=pool.find((c):c is Extract<Card,{kind:'Avatar'}>=>c.kind==='Avatar'&&c.name==='Dragonlord')!;
 const deck={atlas:Array.from({length:10},(_,i)=>({kind:'Site' as const,id:'land'+i,name:'Steppe',elements:['Earth' as const]})),
   spellbook:Array.from({length:10},(_,i)=>({kind:'Unit' as const,id:'hand'+i,name:'Foot Soldier',cost:1,power:1,spellcaster:undefined,threshold:{},element:'Earth' as const})),dragonlordSetAsideName:name};
 const g=startGameWithConfig({avatars:{1:{card:avatar},2:{card:{...avatar,id:'other'}}},decks:{1:deck,2:deck}},'human',{skipMulligan:true});
 g.phase='Main';g.turnNumber=3;g.turn=1;g.avatars[1].tapped=false;
 delete (g as any)._pendingStartChoices;delete (g as any)._pendingDraw;g.firstTurnSiteLock={1:false,2:false};
 g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={type:'Site',id:`s${x},${y}`,name:'Site',controller:1,isWater:y===0,elements:y===0?['Water','Air','Earth','Fire']:['Air','Earth','Fire']};}));
 gainMana(g,1,20);const before=availableMana(g,1);
 invokeDragonlord(g,1);expect(availableMana(g,1),g.log[0]).toBe(before-3);expect((g.avatars[1] as any)._dragonlordCopied).toBe(name);
 invokeDragonlord(g,1);expect(availableMana(g,1)).toBe(before-3);
 return g;
}
function creature(g:Game,name:string,power:number,extra:Partial<Token>={},x=g.avatars[1].x,y=g.avatars[1].y){
 const unit={kind:'Token',id:name,name,element:'Earth',power,x,y,region:'surface',player:2,carrying:[],tapped:false,damage:0,...extra} as Token;
 g.board[y][x].units.push(unit);return unit;
}
it('Adtonitum grants its optional stopping trigger and Movement +1 to the Avatar',async()=>{
 const g=setup('Adtonitum'),av=g.avatars[1],target=creature(g,'Target',6,{},av.x,av.y-1);
 expect((av as any).movementPlus).toBe(1);
 await withModalQueueForTest(req=>{if(req.kind==='confirm')req.resolve(true);else throw Error(req.title);},async()=>{
    expect(moveUnitTo(g,av,target.x,target.y,'surface')).toBe(true);await Promise.resolve();await Promise.resolve();
 });expect(target.damage).toBe(3);
});
it('Caelestis discounts one Dragon at the marked location but does not allow the Avatar into void',async()=>{
 const g=setup('Caelestis'),a=g.avatars[1];g.board[0][0].site=null;
 expect(moveUnitTo(g,a,0,0,'void')).toBe(false);expect(await activateDragonText(g,a.id,'Caelestis')).toBe(true);expect(a.tapped).toBe(true);
 const dragon:Extract<Card,{kind:'Unit'}>={kind:'Unit',id:'dragon',name:'Visiting Dragon',cost:4,power:2,element:'Air',threshold:{},subTypes:['Dragon'],spellcaster:undefined};
 g.handSpells[1].push(dragon);const before=availableMana(g,1);
 (g as any)._pendingUnitMode={pid:1,cardId:dragon.id,source:'hand'};
 await playUnitFromHand(g,1,a.x,a.y,'surface');expect(availableMana(g,1)).toBe(before);
 expect(g.board[a.y][a.x].units.some(u=>u.name===dragon.name)).toBe(true);expect((g as any)._caelestisDiscount[0].used).toBe(true);
});
it('Draco Corvus does not grant Stealth and can hunt a tapped minion',async()=>{
 const g=setup('Draco Corvus'),a=g.avatars[1];expect((a as any).stealth).not.toBe(true);
 const target=creature(g,'Prey',3,{tapped:true,burrowing:true},1,1);
 expect(await activateDragonText(g,a.id,'Draco Corvus')).toBe(true);
 expect(a).toMatchObject({x:1,y:1,tapped:true,region:'surface'});expect(target.region).toBe('underground');
});
it('Draconian Bonekite grants the real burst and one Skeleton per dead minion',()=>{
 const g=setup('Draconian Bonekite'),a=g.avatars[1];creature(g,'Victim',2);
 expect(resolveDraconianBonekiteBurst(g,a.id,{x:a.x,y:a.y,region:'surface'})).toBe(true);
 expect(g.board[a.y][a.x].units.map(u=>u.name)).toContain('Skeleton');expect(a.life).toBe(20);
});
it('Ignis Rex grants fire immunity and once/turn Fire discard without a tap cost',async()=>{
 const g=setup('Ignis Rex'),a=g.avatars[1];a.tapped=true;
 damageUnit(g,a,3,{isDamage:true,sourceElement:'Fire'});expect(a.life).toBe(20);
 const victim=creature(g,'Victim',7);const fire:Extract<Card,{kind:'Site'}>={id:'fuel',kind:'Site',name:'Fire site',elements:['Fire']};
 g.handAtlas[1].push(fire);
 await withModalQueueForTest(req=>{if(req.kind!=='single')throw Error(req.title);const pos=1+a.y*g.width+a.x;const item=req.options.find(o=>o.label.includes('Tile '+pos));req.resolve(item?.value);},async()=>{
  expect(await activateDragonText(g,a.id,'Ignis Rex')).toBe(true);
 });
 expect(victim.damage).toBe(3);expect(g.cemetery[1]).toContainEqual(fire);expect(a.life).toBe(20);expect(await activateDragonText(g,a.id,'Ignis Rex')).toBe(false);
});
it('Kairos grants no immediate Genesis or Deathrite: gaining the text is not entering or dying',()=>{
 const g=setup('Kairos the Archivist');expect(g.avatars[1].name).toBe('Dragonlord');expect((g.avatars[1] as any)._kairosArchive).toBeUndefined();
 expect(g.log.filter(l=>/archives the|restores the archived/.test(l))).toEqual([]);expect((g.avatars[1] as any)._dragonlordCopiedCard.text).toContain('Genesis');
});
it('Moonsong counts even an opponent’s Grey Wolves without copying Dragon subtype or power',()=>{
 const g=setup('Moonsong Talagelum'),a=g.avatars[1],before=strikeDamagePlus(g,a);
 creature(g,'Grey Wolves',2);expect(strikeDamagePlus(g,a)).toBe(before+1);expect((a as any).subTypes).toContain('Grey Wolves');expect((a as any).subTypes).not.toContain('Dragon');
});
it('Talamh gains power for adjacent sites including its own and is immune to opposing forced movement until expiry',()=>{
 const g=setup('Talamh Dreig'),a=g.avatars[1];expect(strikeDamagePlus(g,a)).toBe(a.power+4);
 expect(moveUnitTo(g,a,1,1,'surface',{sourceUnit:g.avatars[2],sourcePlayer:2})).toBe(false);
 endTurnForTest(g);expect((a as any)._dragonlordCopied).toBeUndefined();
 expect(moveUnitTo(g,a,1,1,'surface',{sourceUnit:g.avatars[2],sourcePlayer:2})).toBe(true);
});
it('Vatn can submerge minions here at end of turn, including one that drowns, without submerging the Avatar',async()=>{
 const g=setup('Vatn Draconis'),a=g.avatars[1];g.board[a.y][a.x].site!.isWater=true;
 const swimmer=creature(g,'Fish',3,{submerge:true}),non=creature(g,'Mortal',3);
 await withModalQueueForTest(req=>{if(req.kind!=='confirm')throw Error(req.title);req.resolve(true);},()=>processVatnDraconisAtEndOfTurn(g,1));
 expect(a.region).toBe('surface');expect(swimmer.region).toBe('underwater');expect(g.board[a.y][a.x].units).not.toContain(non);
});
it('Xeraphine offers three dead minions, lets the owner keep one and banishes exactly two',async()=>{
 const g=setup('Xeraphine Konrul');const corpses=[1,2,3].map(n=>({kind:'Unit',name:'Dead '+n,id:'u'+n,power:1,cost:1,threshold:{},element:'Earth',spellcaster:undefined} as const));
 g.cemetery[1].push(...corpses);
 await withModalQueueForTest(req=>{if(req.kind==='multi')req.resolve(corpses.map(c=>c.id));else if(req.kind==='single')req.resolve('u2');else throw Error(req.title);},()=>processXeraphineKonrulAtEndOfTurn(g,1));
 expect(g.handSpells[1].map(c=>c.id)).toContain('u2');expect(g.banished[1].map(c=>c.id).sort()).toEqual(['u1','u3']);
});
