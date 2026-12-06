import { expect, it, vi } from 'vitest';
import { activateAdeptIllusionist, activateAssimilatorSnail, activateFlamecaller, processXeraphineKonrulAtEndOfTurn, resolveBoneyardGenesis } from './App';
import { runSpell } from './abilities/spells';
import { beginCastFromCemetery, resolveImmediateSpell, spendMana, useImposterMask } from './App';
import { activateArcticFoxFromCemetery, handleUnitSummoned, runPlacedSiteGenesisForTest, settleTriggeredWork } from './App';
import { handleArtifactRegionChange, resolveMoveAndAttack, type Artifact } from './App';
import { activateAvatarOfFire, activateAvatarSecondaryForTest, availableMana, beginCastFromHand, beginExternalSpell, isUnitSummonable, playUnitFromHand, prepareDeathspeaker, resolveChaoswishChain, triggerCaptainBaldassare, grantWard, prepareFireSiteAsFireball,
  resolvePendingPlayOnCell, startGameForTest, withModalQueueForTest, type Card, type Game, type Token } from './App';

const avatar = (id:string): Extract<Card,{kind:'Avatar'}> => ({
  id, name:'Avatar of Fire', code:'AVATAR_FIRE', kind:'Avatar', element:'Fire', life:20, power:1,
});
const magic = (name:string, cost:number): Extract<Card,{kind:'Spell'}> => ({
  id:name, name, kind:'Spell', element:'Fire', cost, threshold:{Fire:1},
});
function game() {
  const g = startGameForTest({avatars:{1:{card:avatar('a')},2:{card:avatar('b')}},
    decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.phase='Main'; g.turn=1; g.turnNumber=3; g.firstTurnSiteLock={1:false,2:false}; g.viewRegion='surface';
  g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={id:`site:${x}:${y}`,name:'Red Desert',type:'Site',
    controller:1,elements:['Fire'],isWater:false};}));
  g.avatars[1].tapped=false;
  return g;
}
function token(g:Game,name:string,x:number,y:number,more:Partial<Token>={}) {
  const u:Token={id:name,name,x,y,kind:'Token',player:1,region:'surface',power:8,carrying:[],tapped:false,
    damage:0,element:'Fire',...more};
  g.board[y][x].units.push(u); return u;
}
function site(g:Game,id:string,fire=true) {
  const card:Extract<Card,{kind:'Site'}>={id,name:fire?'Red Desert':'Steppe',kind:'Site',elements:[fire?'Fire':'Earth']};
  g.handAtlas[1].push(card); return card;
}

it.each(['Buried Treasure','Sunken Treasure'])('%s is conjured only under the opponent-selected allied site; an enemy bearer sacrifices it and chooses their decks',async name=>{
  const g=game(), watery=name==='Sunken Treasure', depth=watery?'underwater':'underground';
  const chosen=g.board[1][1].site!, other=g.board[2][2].site!, wrong=g.board[1][2].site!, hostile=g.board[1][3].site!;
  const markWater=(s:typeof chosen,water:boolean)=>{s.isWater=water;s.elements=water?['Water']:['Earth'];};
  markWater(chosen,watery); markWater(other,watery);markWater(hostile,watery);markWater(wrong,!watery);
  hostile.controller=2;
  const treasure:Card={id:'treasure',kind:'ArtifactCard',name,cost:1};
  g.handSpells[1].push(treasure);
  g.decks[2].spellbook.push(magic('Drawn spell',1));
  g.decks[2].atlas.push({id:'draw-site',name:'Steppe',kind:'Site',elements:['Earth']});
  const digger=token(g,'Enemy treasure hunter',1,1,{region:depth,burrowing:true,submerge:true,player:2});
  const seen:string[]=[];
  await withModalQueueForTest(m=>{
    if(m.kind==='single'&&m.title===name){
      seen.push('placement');expect(m.pid).toBe(2);expect(m.allowCancel).toBe(false);
      expect(m.options.map(o=>o.value)).toEqual(expect.arrayContaining([chosen.id,other.id]));
      expect(m.options.map(o=>o.value)).not.toContain(wrong.id);expect(m.options.map(o=>o.value)).not.toContain(hostile.id);
      m.resolve(chosen.id);
    }else if(m.kind==='single'){
      seen.push('draw');expect(m.pid).toBe(2);expect(m.title).toContain('Draw 2 Cards');
      m.resolve(1);
    } else if(m.kind==='confirm') m.resolve(true);
  },async()=>{
    await beginCastFromHand(g,1,treasure.id);
    const a=g.artifacts.find(a=>a.name===name)!;
    expect(a).toMatchObject({x:1,y:1,region:depth,carriedBy:null});
    expect(g.cemetery[1]).toEqual([]);expect(g.handSpells[1]).not.toContain(treasure);
    a.carriedBy=digger.id;digger.carrying.push(a.id);g.board[1][1].artifacts=[];
    g.turn=2;
    await resolveMoveAndAttack(g,2,digger.id,{x:1,y:1,region:'surface'},{skipAttack:true});
    expect(digger.region).toBe('surface');
    expect(g.artifacts).not.toContain(a);expect(digger.carrying).not.toContain(a.id);
    expect(g.cemetery[1].map(c=>c.id)).toContain(treasure.id);expect(g.cemetery[2]).toEqual([]);
    expect(g.handSpells[2].some(c=>c.name==='Drawn spell'),JSON.stringify({log:g.log.slice(0,9),seen,hand:g.handSpells[2].map(c=>c.name),winner:g.winner})).toBe(true);expect(g.handAtlas[2].some(c=>c.id==='draw-site')).toBe(true);
  });
  expect(seen).toEqual(['placement','draw']);
});
it('a Treasure cannot be cast without a matching allied site; merely conjuring or moving a loose relic onto the surface neither sacrifices nor draws',async()=>{
  const g=game(), name='Sunken Treasure',card:Card={id:'relic',name,kind:'ArtifactCard',cost:3};
  g.handSpells[1].push(card);
  const before=availableMana(g,1);
  await beginCastFromHand(g,1,card.id);
  expect(g.handSpells[1]).toContain(card);expect(availableMana(g,1)).toBe(before);expect(g.artifacts).toEqual([]);
  const a:Artifact={id:'loose',name,kind:'Artifact',x:1,y:1,owner:1,player:null,region:'surface',carriedBy:null};
  g.artifacts.push(a);handleArtifactRegionChange(g,a);a.region='underwater';handleArtifactRegionChange(g,a);a.region='surface';handleArtifactRegionChange(g,a);
  expect(g.artifacts).toContain(a);expect(g.cemetery[1]).toEqual([]);
});

it('uses the regular paid casting path for an eligible Fire site, lets another Spellcaster shoot, and discards the original Site', async()=>{
  const g=game(), card=site(g,'fire'), other=site(g,'earth',false);
  const caster=token(g,'Pyromancer',0,1,{spellcaster:true}), enemy=token(g,'Target',1,1,{player:2});
  expect(prepareFireSiteAsFireball(g,1,card.id)).toBe(false);
  expect(activateAvatarOfFire(g,1)).toBe(true);
  expect(prepareFireSiteAsFireball(g,1,other.id)).toBe(false);
  expect(prepareFireSiteAsFireball(g,1,card.id)).toBe(true);
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm') m.resolve(true);
    else if(m.kind==='single') m.resolve(m.options.find(o=>o.label.includes(caster.name))?.value);
  },()=>resolvePendingPlayOnCell(g,enemy.x,enemy.y));
  expect(enemy.damage).toBe(4);
  expect(availableMana(g,1)).toBe(before-4);
  expect(g.handAtlas[1]).toEqual([other]);
  expect(g.cemetery[1].filter(c=>c.id===card.id)).toEqual([card]);
  expect(g.spellsCastThisTurn[1]).toEqual(['Fire']);
});
it('cancelled or unaffordable Fireball does not consume the physical site or let non-Fire threshold pay',async()=>{
  const g=game(), card=site(g,'fire');
  activateAvatarOfFire(g,1);
  expect(prepareFireSiteAsFireball(g,1,card.id)).toBe(true);
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(false);},()=>resolvePendingPlayOnCell(g,1,1));
  expect(g.handAtlas[1]).toContain(card);
  expect(g.cemetery[1]).toEqual([]);
  expect(availableMana(g,1)).toBe(before);
  g.board.flat().forEach(cell=>{cell.site!.elements=['Earth'];});
  expect(prepareFireSiteAsFireball(g,1,card.id)).toBe(false);
  g.turn=2;
  expect(prepareFireSiteAsFireball(g,1,card.id)).toBe(false);
});
it.each([false,true])('Backstab allows two opposing minions; moves only if needed, then strikes without retaliation (same tile %s)',async same=>{
  const g=game(), spell=magic('Backstab',2);
  const striker=token(g,'Opposing striker',same?2:1,1,{player:2,power:3}), victim=token(g,'Tapped victim',2,1,{player:2,tapped:true});
  g.handSpells[1].push(spell);
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(true);},async()=>{
    await beginCastFromHand(g,1,spell.id);
    await resolvePendingPlayOnCell(g,victim.x,victim.y);
  });
  expect(striker).toMatchObject({x:2,y:1,damage:0,tapped:false});
  expect(victim.damage).toBe(3);
  expect(g.cemetery[1].map(c=>c.id)).toContain(spell.id);
});
it.each(['split targets','wrong caster','hidden striker'])('rejects Backstab before spending: %s',async reason=>{
  const g=game(), spell=magic('Backstab',2), region=reason==='wrong caster'?'underground':'surface';
  token(g,'Tapped victim',2,1,{player:2,tapped:true,region});
  token(g,'Striker',1,1,{player:2,region:reason==='split targets'?'underground':region,stealth:reason==='hidden striker'});
  g.viewRegion=region;
  g.handSpells[1].push(spell);
  const before=availableMana(g,1);
  await beginCastFromHand(g,1,spell.id);
  await resolvePendingPlayOnCell(g,2,1);
  expect(availableMana(g,1)).toBe(before);
  expect(g.handSpells[1]).toContain(spell);
  expect(g.cemetery[1]).toEqual([]);
});
it('breaks enemy Ward on the declared Backstab striker instead of moving it or striking a substitute',async()=>{
  const g=game(), spell=magic('Backstab',2);
  const s=token(g,'Striker',1,1,{player:2}), v=token(g,'Victim',2,1,{player:2,tapped:true});
  grantWard(s,1,g);
  g.handSpells[1].push(spell);
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(true);},async()=>{
    await beginCastFromHand(g,1,spell.id); await resolvePendingPlayOnCell(g,2,1);
  });
  expect(s.x).toBe(1); expect(v.damage).toBe(0); expect((s as any)._ward??0).toBe(0);
  expect(g.cemetery[1].map(c=>c.id)).toContain(spell.id);
});
it('Burning Hands lets an allied non-Spellcaster Mortal or ordinary Spellcaster cast; both arms use the printed 2/1 diagram in its region',async()=>{
  const g=game(), spell=magic('Burning Hands',3);
  const caster=token(g,'Foot Soldier',2,2,{subTypes:['Mortal']});
  token(g,'Enemy Mortal',2,2,{subTypes:['Mortal'],player:2});
  const n1=token(g,'Near north',2,1), n2=token(g,'Far north',2,0,{player:2});
  const e1=token(g,'Near east',3,2,{player:2}), e2=token(g,'Far east',4,2);
  const sw=token(g,'Off arm',1,3), below=token(g,'Below near north',2,1,{region:'underground'});
  g.handSpells[1].push(spell);
  let directions=0;
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm') m.resolve(true);
    else if(m.kind==='single' && m.title==='Select Spellcaster') {
      expect(m.options.map(o=>o.label).join(' ')).not.toMatch(/Enemy Mortal/);
      expect(m.options.map(o=>o.label).join(' ')).toContain('Avatar');
      m.resolve(m.options.find(o=>o.label.includes(caster.name))!.value);
    } else if(m.kind==='single') {
      if(directions++) { expect(m.options.map(o=>o.value)).not.toContain('N'); m.resolve('E'); }
      else m.resolve('N');
    }
  },()=>beginCastFromHand(g,1,spell.id));
  expect(directions).toBe(2);
  expect([n1.damage,n2.damage,e1.damage,e2.damage,sw.damage,below.damage]).toEqual([2,1,2,1,0,0]);
  expect(g.cemetery[1].map(c=>c.id)).toContain(spell.id);
});
it('ordinary Avatar can still cast Burning Hands without a Mortal and may cancel its direction declaration without payment',async()=>{
  const g=game(), spell=magic('Burning Hands',3); g.handSpells[1].push(spell);
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm') m.resolve(true);
    else if(m.kind==='single') m.resolve(null);
  },()=>beginCastFromHand(g,1,spell.id));
  expect(availableMana(g,1)).toBe(before); expect(g.handSpells[1]).toContain(spell); expect(g.cemetery[1]).toEqual([]);
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm') m.resolve(true);
    else if(m.kind==='single') m.resolve(m.options[0].value);
  },()=>beginCastFromHand(g,1,spell.id));
  expect(availableMana(g,1)).toBe(before-3); expect(g.cemetery[1].map(c=>c.id)).toContain(spell.id);
});

const lootUnit=():Extract<Card,{kind:'Unit'}>=>({id:'footsoldier',kind:'Unit',name:'Foot Soldier',cost:2,power:1,
  spellcaster:undefined,element:'Water',threshold:{Water:6}});
const lootAura=():Extract<Card,{kind:'AuraCard'}>=>({id:'sphere',kind:'AuraCard',name:'Sphere of Animosity',element:'Water',cost:2,threshold:{Water:6}});
const lootArtifact=():Extract<Card,{kind:'ArtifactCard'}>=>({id:'sword',kind:'ArtifactCard',name:'Blade of Thorns',cost:2});

it.each([true,false])('Bureau: Feast for Crows can pay once for both dead copies or skip the cemetery but still banish hand and book (pay %s)',async pay=>{
  const g=game(), bureau=g.board[0][0].site!;
  bureau.name='Bureau of Occult Control';bureau.controller=pay?2:1;
  const card=lootUnit();g.cemetery[2]=[{...card,id:'dead1'},{...card,id:'dead2'}];
  g.handSpells[2]=[{...card,id:'hand'}];g.decks[2].spellbook=[{...card,id:'book'}];
  const before=availableMana(g,1);let asks=0;
  await withModalQueueForTest(m=>{
    if(m.kind==='input')m.resolve(card.name);
    else if(m.kind==='confirm'){expect(m.pid).toBe(1);expect(m.title).toContain('Bureau');asks++;m.resolve(pay);}
    else throw Error(m.title);
  },()=>runSpell(g,1,magic('Feast for Crows',1),{kind:'immediate'}));
  expect(asks).toBe(1);expect(g.cemetery[2]).toHaveLength(pay?0:2);
  expect(g.banished[2].length).toBe(pay?4:2);
  expect(availableMana(g,1)).toBe(before-(pay?2:0));
});
it.each(['Feast for Crows','Raise Dead','Pendragon Legacy','Rescue','Return to Nature'])('Bureau: %s pays its single access before a responding Sturmgeist kills its caster',async name=>{
  const g=game(),spell=magic(name,1),u={...lootUnit(),id:'dead',rarity:'Unique' as const};
  const mage=token(g,'Fragile spellcaster',2,1,{power:1,spellcaster:true});
  token(g,'Sturmgeist',3,2,{player:2,power:3,airborne:true});
  g.board[0][0].site!.name='Bureau of Occult Control';
  const owner=name==='Feast for Crows'?2:1;
  g.cemetery[owner]=[u];g.handSpells[1]=[spell];
  const mana=availableMana(g,1);let asks=0;
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm' && m.title==='Bureau of Occult Control'){
      expect(availableMana(g,1)).toBe(mana-spell.cost);
      expect(g.board[1][2].units).toContain(mage);asks++;m.resolve(true);
    }else if(m.kind==='multi' && name==='Return to Nature') m.resolve([u.id]);
    else if(m.kind==='confirm') m.resolve(true);
    else throw Error(m.title);
  },()=>resolveImmediateSpell(g,1,spell,{forcedCaster:mage}));
  expect(asks).toBe(1);
  expect(g.cemetery[owner]).toContain(u);expect(g.cemetery[1].some(c=>c.id===spell.id)).toBe(true);
  expect(availableMana(g,1)).toBe(mana-spell.cost-2);
  expect([...g.log].reverse().join(' ')).toMatch(/taxes access.*Sturmgeist.*resolves without effect/);
});
it.each(['paid','declined','originally free'] as const)('Bureau: Feast for Crows retains %s declaration if the site changes before resolution',async decision=>{
  const g=game(),spell=magic('Feast for Crows',1),u=lootUnit(),s=g.board[0][0].site!;
  const bureau='Bureau of Occult Control';
  if(decision!=='originally free')s.name=bureau;
  g.handSpells[1]=[spell];g.handSpells[2]=[{...u,id:'hand'}];g.cemetery[2]=[{...u,id:'dead'}];
  const mana=availableMana(g,1),steps:string[]=[];
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm' && m.title===bureau){steps.push('access');m.resolve(decision==='paid');}
    else if(m.kind==='input'){steps.push('resolve');s.name=decision==='originally free'?bureau:'Steppe';m.resolve(u.name);}
    else if(m.kind==='confirm')m.resolve(true);
    else throw Error(m.title);
  },()=>resolveImmediateSpell(g,1,spell,{forcedCaster:g.avatars[1]}));
  expect(steps).toEqual(decision==='originally free'?['resolve']:['access','resolve']);
  expect(g.banished[2].map(c=>c.id).sort()).toEqual(decision==='declined'?['hand']:['dead','hand']);
  expect(availableMana(g,1)).toBe(mana-spell.cost-(decision==='paid'?2:0));
});
it('Bureau: declining an Adept cemetery search still summons a physical hand copy',async()=>{
  const g=game(), adept=token(g,'Adept Illusionist',1,1), card={...lootUnit(),name:adept.name};
  g.board[0][0].site!.name='Bureau of Occult Control';g.cemetery[1]=[{...card,id:'dead'}];g.handSpells[1]=[{...card,id:'hand'}];
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm')m.resolve(false);
    else if(m.kind==='single'){expect(m.options.every(o=>!o.label.includes('cemetery'))).toBe(true);m.resolve(m.options[0].value);}
  },()=>activateAdeptIllusionist(g,1,adept.id));
  expect(g.cemetery[1][0].id).toBe('dead');expect(g.handSpells[1]).toEqual([]);
  expect(g.board.flat().flatMap(c=>c.units).some(u=>(u as any)._srcCard?.id==='hand')).toBe(true);
  expect(availableMana(g,1)).toBe(before);
});
it('Bureau: native Ghostfire charges only after a legal declaration; direction cancellation and insufficient combined funds leave the physical Magic in place',async()=>{
  const g=game(),spell={...magic('Ghostfire',1),text:'You may cast this from your cemetery.'};
  g.board[0][0].site!.name='Bureau of Occult Control';g.cemetery[1]=[spell];const mana=availableMana(g,1);
  const attempt=(cancel:boolean)=>withModalQueueForTest(m=>{
    if(m.kind==='single' && m.title==='Ghostfire')m.resolve(cancel?null:'N');
    else if(m.kind==='confirm')m.resolve(true);
    else if(m.kind==='single')m.resolve(m.options[0].value);
    else throw Error(m.title);
  },()=>beginCastFromCemetery(g,1,spell.id));
  await attempt(true);expect(g.cemetery[1]).toEqual([spell]);expect(availableMana(g,1)).toBe(mana);
  spell.cost=mana-1;await attempt(false);expect(g.cemetery[1]).toEqual([spell]);expect(availableMana(g,1)).toBe(mana);
  spell.cost=1;await attempt(false);expect(g.cemetery[1]).toEqual([]);expect(g.banished[1].map(c=>c.id)).toEqual([spell.id]);
  expect(availableMana(g,1)).toBe(mana-3);expect(g.log.filter(x=>x.includes('taxes access'))).toHaveLength(1);
});
it.each([1,2])('Bureau: native Ghostfire uses Blood Mana for the spell but still needs two actual mana for access (%s available)',async funds=>{
  const g=game(),spell={...magic('Ghostfire',4),text:'You may cast this from your cemetery.'};
  g.board[0][0].site!.name='Bureau of Occult Control';g.cemetery[1]=[spell];
  spendMana(g,1,availableMana(g,1)-funds);(g as any)._bloodMana={1:{turn:g.turnNumber}};
  const life=g.avatars[1].life;
  await withModalQueueForTest(m=>{
    if(m.kind==='single')m.resolve(m.title==='Ghostfire'?'E':m.options[0].value);else if(m.kind==='confirm')m.resolve(true);
  },()=>beginCastFromCemetery(g,1,spell.id));
  expect(g.avatars[1].life).toBe(life-(funds===2?4:0));expect(availableMana(g,1)).toBe(funds===2?0:1);
  expect(g.banished[1].some(c=>c.id===spell.id)).toBe(funds===2);
});
it('Bureau: plundered Corpse Explosion rejects incomplete intersections and a canceled confirmation, then its one access covers casting and every dealt corpse',async()=>{
  const g=game(),cap=token(g,'Captain Baldassare',0,0),spell=magic('Corpse Explosion',1);
  g.board[0][0].site!.name='Bureau of Occult Control';g.decks[2].spellbook=[spell];triggerCaptainBaldassare(g,cap,2);
  const corpses=[{...lootUnit(),id:'corpse1',power:1},{...lootUnit(),id:'corpse2',power:1}];
  g.cemetery[1]=[...corpses];const mana=availableMana(g,1);
  const attempt=(x:number,ok:boolean)=>withModalQueueForTest(m=>{
    if(m.kind==='confirm' && m.title==='Bureau of Occult Control') throw Error('Unexpected second fee');
    if(m.kind==='confirm')m.resolve(ok);
    else if(m.kind==='single')m.resolve(m.options[0].value);
    else throw Error(m.title);
  },async()=>{expect(await beginExternalSpell(g,1,spell.id,'plunder')).toBe(true);await resolvePendingPlayOnCell(g,x,0);});
  await attempt(g.width-1,true);await attempt(1,false);
  expect(g.cemetery[1].map(c=>c.id)).toEqual(corpses.map(c=>c.id));expect(availableMana(g,1)).toBe(mana);
  await attempt(1,true);expect(availableMana(g,1)).toBe(mana-3);
  expect(g.banished[1].map(c=>c.id).sort()).toEqual(['corpse1','corpse2']);
  expect(g.log.filter(x=>x.includes('taxes access'))).toHaveLength(1);
  expect(await beginExternalSpell(g,1,spell.id,'plunder')).toBe(false);
});
it.each([true,false])('Bureau: hand-cast Corpse Explosion may decline or pay before a responding Sturmgeist kills the caster (pay %s)',async paid=>{
  const g=game(),mage=token(g,'Fragile spellcaster',2,1,{power:1,spellcaster:true}),corpse=lootUnit();
  token(g,'Sturmgeist',3,2,{player:2,power:3,airborne:true});
  const spell={...magic('Corpse Explosion',1),_exclusiveToUnitId:mage.id};
  g.board[0][0].site!.name='Bureau of Occult Control';g.handSpells[1]=[spell];g.cemetery[1]=[corpse];
  const mana=availableMana(g,1);let asked=0;
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm'&&m.title==='Bureau of Occult Control'){asked++;expect(g.board[1][2].units).toContain(mage);m.resolve(paid);}
    else if(m.kind==='confirm')m.resolve(true);
    else if(m.kind==='single')m.resolve(m.options.find(o=>String(o.label).includes(mage.name))?.value??m.options[0].value);
    else throw Error(m.title);
  },async()=>{await beginCastFromHand(g,1,spell.id);await resolvePendingPlayOnCell(g,1,1);});
  expect(asked).toBe(1);expect(g.cemetery[1]).toContain(corpse);expect(g.banished[1]).toHaveLength(0);
  expect(availableMana(g,1)).toBe(mana-1-(paid?2:0));expect(g.log.some(x=>x.includes('resolves without effect'))).toBe(true);
});
it.each(['Release the Hounds','Harvest Festival'])('Bureau: %s spends one collection fee, uses real available cards only and never fabricates a missing one',async name=>{
  const g=game(),hounds=name==='Release the Hounds';g.board[0][0].site!.name='Bureau of Occult Control';
  const physical={...lootUnit(),id:'physical',name:hounds?'Hellhounds':'Serava Townsfolk'}, unrelated={...lootUnit(),id:'other'};
  g.decks[1].collection=[physical,unrelated];
  const before=availableMana(g,1);
  const cast=()=>runSpell(g,1,magic(name,1),hounds?{kind:'immediate'}:{kind:'click',x:1,y:1});
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(false);},cast);
  expect(g.decks[1].collection).toEqual([physical,unrelated]);
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(true);},cast);
  const units=g.board.flat().flatMap(c=>c.units).filter(u=>u.kind==='Token');
  expect(units).toHaveLength(1);expect(units[0]).toMatchObject({_srcCard:{id:physical.id}});
  if(hounds){expect(units[0]).toMatchObject({_chargeGrantedTurnNumber:g.turnNumber,summonedThisTurn:false});}
  expect(g.decks[1].collection).toEqual([unrelated]);expect(availableMana(g,1)).toBe(before-2);
  await withModalQueueForTest(m=>{throw Error('No collectable card for '+m.title);},cast);
  expect(g.board.flat().flatMap(c=>c.units).filter(u=>u.kind==='Token')).toHaveLength(1);
});
it('Bureau: Return to Nature still draws the spell when declining protected-zone access, choosing zero or finding empty cemeteries',async()=>{
  const g=game(),spell=magic('Return to Nature',0), corpse=lootUnit();g.board[0][0].site!.name='Bureau of Occult Control';
  g.cemetery[2]=[corpse];g.decks[1].spellbook=['a','b','c'].map(id=>({...lootUnit(),id}));
  const before=availableMana(g,1);
  for(const pending of [{kind:'pick',targetPid:2,cardIds:[corpse.id]},{kind:'pick',targetPid:2,cardIds:[]},{kind:'fizzle',reason:'no-cemetery'}]){
    (g as any)._pendingReturnToNature={pid:1,...pending};
    await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(false);},()=>runSpell(g,1,spell,{kind:'immediate'}));
  }
  expect(g.handSpells[1].map(c=>c.id)).toEqual(['a','b','c']);expect(g.cemetery[2]).toEqual([corpse]);expect(availableMana(g,1)).toBe(before);
});
it('Bureau: Raise Dead pays before random selection, can raise an enemy card far from the Avatar, and preserves its owner',async()=>{
  const g=game(),dead=lootUnit();g.board[0][0].site!.name='Bureau of Occult Control';g.cemetery[2]=[dead];
  let accepted=false;
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm'){accepted=true;m.resolve(true);}
    else if(m.kind==='single'){expect(accepted).toBe(true);m.resolve(m.options.find(o=>o.label==='Tile 1 · surface')!.value);}
  },()=>runSpell(g,1,magic('Raise Dead',1),{kind:'immediate'}));
  expect(g.cemetery[2]).toEqual([]);expect(g.board[0][0].units).toContainEqual(expect.objectContaining({player:1,_ownerPid:2,_srcCard:dead}));
});
it('Bureau: Pendragon Legacy permits one chosen Unique and one declared draw from Atlas; Rescue cannot return a minion on refused access',async()=>{
  const g=game(),keep={...lootUnit(),id:'keep',rarity:'Unique'},back={...lootUnit(),id:'back',rarity:'Unique'};
  g.board[0][0].site!.name='Bureau of Occult Control';g.cemetery[1]=[keep,back];
  g.decks[1].atlas.push({kind:'Site',id:'draw',name:'Steppe',elements:['Earth']});
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(true);if(m.kind==='multi')m.resolve([back.id]);if(m.kind==='single')m.resolve(1);},
    ()=>runSpell(g,1,magic('Pendragon Legacy',0),{kind:'immediate'}));
  expect(g.cemetery[1]).toEqual([keep]);expect(g.handAtlas[1].map(c=>c.id)).toContain('draw');expect(g.decks[1].spellbook).toContainEqual(back);
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(false);},()=>runSpell(g,1,magic('Rescue',0),{kind:'immediate'}));
  expect(g.cemetery[1]).toEqual([keep]);expect(g.handSpells[1]).toEqual([]);
});
it('Bureau: Boneyard collects access from each participant independently; an unpaid opposing player still sees the allied summon',async()=>{
  const g=game(),card=lootUnit();
  g.board[0][0].site!.name='Bureau of Occult Control';g.board[2][2].site!.controller=2;g.board[2][3].site!.controller=2;
  g.cemetery[1].push({...card,id:'one'});g.cemetery[2].push({...card,id:'two'});
  const before=availableMana(g,1),fees:number[]=[];
  await withModalQueueForTest(m=>{
    if(m.kind==='confirm'){fees.push(m.pid!);m.resolve(m.pid===1);}
    else if(m.kind==='single')m.resolve(m.options[0].value);
  },()=>resolveBoneyardGenesis(g,1,1));
  expect(fees).toEqual([1]);expect(g.log.some(l=>l.includes('blocks access'))).toBe(true);expect(availableMana(g,1)).toBe(before-2);
  expect(g.cemetery[2]).toHaveLength(1);expect(g.cemetery[1]).toHaveLength(0);
  expect(g.board[1][1].units.some(u=>(u as any)._srcCard?.id==='one')).toBe(true);
});
it('Bureau: a single Stitched Abomination Genesis can use three minions for one access, never a second Genesis or fee',async()=>{
  const g=game(),abom=token(g,'Stitched Abomination',1,1),card={...lootUnit(),name:abom.name};
  g.board[0][0].site!.name='Bureau of Occult Control';
  g.cemetery[1]=['a','b','c','d'].map(id=>({...lootUnit(),id,power:1}));
  const before=availableMana(g,1);let asks=0;
  await withModalQueueForTest(m=>{if(m.kind==='confirm'){asks++;m.resolve(true);}else if(m.kind==='multi')m.resolve([0,1,2]);else throw Error(m.title);},
    ()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,abom,card)));
  expect(asks).toBe(1);expect(g.cemetery[1].map(c=>c.id)).toEqual(['d']);expect(g.banished[1]).toHaveLength(3);expect(availableMana(g,1)).toBe(before-2);
});
it('Bureau: Sphinx Sarcophagus removes an identical pair of minion spells spanning both cemeteries for a single fee',async()=>{
  const g=game(),s=g.board[1][1].site!,u=lootUnit();
  g.board[0][0].site!.name='Bureau of Occult Control';s.name='Sphinx Sarcophagus';g.cemetery[1]=[{...u,id:'a'}];g.cemetery[2]=[{...u,id:'b'}];
  g.decks[1].spellbook=[{...u,id:'reward'}];const before=availableMana(g,1);
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(true);},()=>settleTriggeredWork(g,()=>runPlacedSiteGenesisForTest(g,1,1,1,{kind:'Site',id:s.id,name:s.name,elements:[]})));
  expect(g.banished[1][0].id).toBe('a');expect(g.banished[2][0].id).toBe('b');expect(g.handSpells[1][0].id).toBe('reward');expect(availableMana(g,1)).toBe(before-2);
});
it('Bureau: Arctic Fox must have the access fee in addition to its own mana cost',async()=>{
  const g=game(),fox={...lootUnit(),name:'Arctic Fox'},ally=token(g,'Ally',1,2);
  g.board[0][0].site!.name='Bureau of Occult Control';g.cemetery[1]=[fox];
  const before=availableMana(g,1);
  expect(await activateArcticFoxFromCemetery(g,1,fox.id,ally.id)).toBe(true);
  expect(availableMana(g,1)).toBe(before-3);expect(g.cemetery[1]).toEqual([]);expect(ally.stealth).toBe(true);
});
it('Bureau: Vengeful Heir declares an opposing dead Knight, preserves it on an illegal site, then pays the fee once for a legal summon',async()=>{
  const g=game(),heir={...lootUnit(),name:'Vengeful Heir',id:'heir',threshold:{},cost:2},corpse={...lootUnit(),name:'Fallen',id:'knight',subTypes:['Knight']};
  g.board[0][0].site!.name='Bureau of Occult Control';g.handSpells[1]=[heir];g.cemetery[2]=[corpse];g.board[1][2].site=null;
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{if(m.kind==='single')m.resolve(m.options.find(o=>o.label.includes('P2 cemetery'))!.value);},async()=>{
    for(const x of [2,1]){
      (g as any)._pendingUnitMode={pid:1,cardId:heir.id,region:'surface'};
      await playUnitFromHand(g,1,x,1,'surface');
      expect(g.cemetery[2]).toEqual(x===2?[corpse]:[]);
      expect(availableMana(g,1)).toBe(x===2?before:before-4);
    }
  });
  expect(g.banished[2]).toEqual([corpse]);expect(g.board[1][1].units.some(u=>u.name===corpse.name && (u as any)._physicalFormCard.id===heir.id)).toBe(true);
});
it.each(['Recurring Specter','The Hexham Haunts'])('Bureau: a native cemetery cast of %s requires both normal mana and access; a shortfall spends neither',async name=>{
  const g=game(),region=name==='Recurring Specter'?'surface':'underground';
  g.board[0][0].site!.name='Bureau of Occult Control';
  const before=availableMana(g,1),card={...lootUnit(),name,burrowing:region==='underground',cost:before-1,threshold:{}};
  g.cemetery[1]=[card];
  const attempt=async()=>{
    (g as any)._pendingUnitMode={pid:1,cardId:card.id,source:'cemetery',region};
    await playUnitFromHand(g,1,1,1,region);
  };
  await attempt();expect(availableMana(g,1)).toBe(before);expect(g.cemetery[1]).toEqual([card]);
  card.cost=1;await attempt();expect(availableMana(g,1)).toBe(before-3);expect(g.cemetery[1]).toEqual([]);
  expect(g.board[1][1].units.some(u=>u.region===region && (u as any)._srcCard?.id===card.id)).toBe(true);
});
it.each(['shortfall','cancel selection','cancel payment','stale physical mask','paid'] as const)('Bureau: Imposter mask declaration — %s',async mode=>{
  const g=game(),mask={...avatar('mask-1'),name:'Sorcerer'},spare={...avatar('mask-2'),name:'Geomancer'};
  g.avatars[1].name='Imposter';g.decks[1].collection=[mask,spare];g.board[0][0].site!.name='Bureau of Occult Control';
  if(mode==='shortfall')spendMana(g,1,availableMana(g,1)-4);const mana=availableMana(g,1);
  await withModalQueueForTest(q=>{
    expect(q.pid).toBe(1);expect(availableMana(g,1)).toBe(mana);
    if(q.kind==='single')q.resolve(mode==='cancel selection'?null:0);
    else if(q.kind==='confirm'){if(mode==='stale physical mask')g.decks[1].collection!.shift();q.resolve(mode!=='cancel payment');}
    else throw Error(q.title);
  },()=>useImposterMask({state:g,pid:1}));
  expect(availableMana(g,1)).toBe(mana-(mode==='paid'?5:0));
  expect(g.avatars[1].name).toBe(mode==='paid'?'Sorcerer':'Imposter');
  expect(g.banished[1].map(c=>c.id)).toEqual(mode==='paid'?['mask-1']:[]);
});
it.each(['decline','pay','fewer than three','insufficient mana'] as const)('Bureau: Legion of Gall privately looks even without access, removes exactly three when possible — %s',async mode=>{
  const g=game(),u=token(g,'Legion of Gall',1,1),card={...lootUnit(),name:u.name};
  const cards=['Secret A','Secret B','Secret C','Secret D'].slice(0,mode==='fewer than three'?2:4).map((name,i)=>({...magic(name,1),id:String(i)}));
  g.decks[2].collection=[...cards];g.board[0][0].site!.name='Bureau of Occult Control';
  if(mode==='insufficient mana')spendMana(g,1,availableMana(g,1)-1);const mana=availableMana(g,1),steps:string[]=[];
  await withModalQueueForTest(q=>{
    expect(q.pid).toBe(1);steps.push(q.title);
    if(q.kind==='single'&&q.title.endsWith('collection')){expect(q.options).toHaveLength(2);q.resolve(2);}
    else if(q.kind==='confirm'){expect(q.title).toBe('Bureau of Occult Control');q.resolve(mode!=='decline');}
    else if(q.kind==='single'&&q.title.endsWith('look')){expect(String(q.message)).toContain('Secret A');q.resolve(true);}
    else if(q.kind==='single'&&q.title.endsWith('banish')){expect(q.allowCancel).toBe(false);q.resolve(q.options[q.options.length-1].value);}
    else throw Error(q.title);
  },()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,u,card)));
  const paid=mode==='pay'||mode==='fewer than three';
  expect(g.banished[2].map(c=>c.id).sort()).toEqual(mode==='pay'?['1','2','3']:mode==='fewer than three'?['0','1']:[]);
  expect(g.decks[2].collection).toHaveLength(cards.length-(paid?Math.min(3,cards.length):0));
  expect(availableMana(g,1)).toBe(mana-(paid?2:0));
  expect(steps[0]).toBe('Legion of Gall — collection');
  if(mode!=='insufficient mana')expect(steps[1]).toBe('Bureau of Occult Control');
  if(!paid){expect(steps[steps.length-1]).toBe('Legion of Gall — look');expect(g.log.join(' ')).not.toMatch(/Secret [A-D]/);}
});
it('Bureau: refusing Flamecaller access keeps its entire grave, tap and mana; accepting pays once for any number of dead Fire minions',async()=>{
  const g=game(),dead={...lootUnit(),threshold:{Fire:1}};g.cemetery[1]=[{...dead,id:'first'},{...dead,id:'second'}];
  g.avatars[1].name='Flamecaller';g.board[0][0].site!.name='Bureau of Occult Control';const before=availableMana(g,1);
  for(const yes of [false,true]){
    await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(yes);else if(m.kind==='single')m.resolve('S');},
      async()=>expect(await activateFlamecaller(g,1)).toBe(yes));
    expect(g.avatars[1].tapped).toBe(yes);expect(g.cemetery[1].length).toBe(yes?0:2);expect(availableMana(g,1)).toBe(before-(yes?2:0));
  }
});
it('Bureau: a single fee authorizes Xeraphine to remove all three cards, while refusing costs no mana and a Snail cannot banish or consume its activation',async()=>{
  const g=game(),snail=token(g,'Assimilator Snail',1,1);token(g,'Xeraphine Konrul',2,1);
  g.board[0][0].site!.name='Bureau of Occult Control';
  const cards=['1','2','3'].map(id=>({...lootUnit(),id}));g.cemetery[1]=cards.slice();
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(false);else if(m.kind==='single')m.resolve(m.options[0].value);},
    ()=>activateAssimilatorSnail(g,1,snail.id));
  expect((snail as any)._snailUsedTurn).toBeUndefined();expect(g.cemetery[1]).toEqual(cards);expect(availableMana(g,1)).toBe(before);
  await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(true);else if(m.kind==='multi')m.resolve(cards.map(c=>c.id));
    else if(m.kind==='single')m.resolve('2');},()=>processXeraphineKonrulAtEndOfTurn(g,1));
  expect(g.cemetery[1]).toEqual([]);expect(g.handSpells[1]).toContainEqual(cards[1]);
  expect(g.banished[1]).toHaveLength(2);expect(availableMana(g,1)).toBe(before-2);
});
it('Baldassare grants all discarded spell types from the physical cemetery, not the hand; casts cost mana, preserve owner and consume permission',async()=>{
  const g=game(), cap=token(g,'Captain Baldassare',0,0), u=lootUnit(), a=lootAura(), relic=lootArtifact();
  g.decks[2].spellbook=[u,a,relic];
  triggerCaptainBaldassare(g,cap,2);
  expect(g.handSpells[1]).toHaveLength(0);
  expect(g.cemetery[2]).toEqual([u,a,relic]);
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{
    if (m.kind==='confirm')m.resolve(true);
    else if (m.kind==='single')m.resolve(m.options[0].value);
  },async()=>{
    expect(await beginExternalSpell(g,1,u.id,'plunder')).toBe(true);
    await playUnitFromHand(g,1,0,1,'surface');
    expect(await beginExternalSpell(g,1,a.id,'plunder')).toBe(true);
    await resolvePendingPlayOnCell(g,1,1);
    expect(await beginExternalSpell(g,1,relic.id,'plunder')).toBe(true);
    await resolvePendingPlayOnCell(g,1,0);
  });
  expect(g.cemetery[2]).toHaveLength(0);
  expect(g.board[1][0].units).toContainEqual(expect.objectContaining({player:1,_ownerPid:2,_srcCard:u}));
  expect(g.auras).toContainEqual(expect.objectContaining({player:1,name:a.name}));
  expect(g.artifacts).toContainEqual(expect.objectContaining({_cardOwnerPid:2,_srcCard:relic}));
  expect(availableMana(g,1)).toBe(before-6);
  expect(await beginExternalSpell(g,1,u.id,'plunder')).toBe(false);
});
it('Baldassare casts a plundered Magic once, retains it in the original cemetery, and cannot reuse unspent permissions next turn',async()=>{
  const g=game(), cap=token(g,'Captain Baldassare',0,0);
  const m={...magic('Burning Hands',3),threshold:{Water:5}}, untouched=lootUnit();
  g.decks[2].spellbook=[m,untouched];
  triggerCaptainBaldassare(g,cap,2);
  await withModalQueueForTest(q=>{
    if(q.kind==='confirm')q.resolve(true);
    else if(q.kind==='single')q.resolve(q.options[0].value);
  },()=>beginExternalSpell(g,1,m.id,'plunder'));
  expect(g.cemetery[2].filter(c=>c.id===m.id)).toEqual([m]);
  expect(g.handSpells[1]).toHaveLength(0); expect(g.cemetery[1]).toHaveLength(0);
  expect(await beginExternalSpell(g,1,m.id,'plunder')).toBe(false);
  g.turnNumber+=2;
  expect(await beginExternalSpell(g,1,untouched.id,'plunder')).toBe(false);
});
it.each(['Unit','AuraCard','ArtifactCard','Spell'] as const)('Dhol Chants reveals by unique actual untapped allies and awaits the free %s cast',async kind=>{
  const g=game(), chants=magic('Dhol Chants',2), avatar=g.avatars[1];
  const recruit=token(g,'Recruit',avatar.x,avatar.y,{summonedThisTurn:true});
  token(g,'Tapped',avatar.x,avatar.y,{tapped:true});
  const eligible=kind==='Unit'?{...lootUnit(),threshold:{},cost:42}:kind==='AuraCard'?{...lootAura(),threshold:{},cost:42}:
    kind==='ArtifactCard'?{...lootArtifact(),cost:42}:{...magic('Burning Hands',42),threshold:{}};
  const illegal={...magic('Earthquake',2),threshold:{Earth:4}}, untouched=magic('Untouched',2);
  g.handSpells[1].push(chants); g.decks[1].spellbook=[illegal,eligible,untouched];
  const before=availableMana(g,1);
  await withModalQueueForTest(q=>{
    if(q.kind==='confirm')q.resolve(true);
    else if(q.kind==='multi'){
      expect(q.options.map(o=>o.value).sort()).toEqual([avatar.id,recruit.id].sort());q.resolve([avatar.id,recruit.id]);
    } else if(q.kind==='single') {
      expect(q.options.map(o=>o.label)).not.toContain('Earthquake');
      expect(g.handSpells[1]).not.toContain(eligible);
      q.resolve(q.options.find(o=>o.value==='0,1')?.value??q.options[0].value);
    }
  },()=>beginCastFromHand(g,1,chants.id));
  expect(avatar.tapped).toBe(true); expect(recruit.tapped).toBe(true);
  expect(g.decks[1].spellbook).toEqual([untouched,illegal]);
  expect(availableMana(g,1)).toBe(before-2);
  if(kind==='Unit') expect(g.board[1][0].units.some(u=>(u as any)._srcCard?.id===eligible.id)).toBe(true);
  if(kind==='Spell') expect(g.cemetery[1].filter(c=>c.id===eligible.id)).toEqual([eligible]);
  if(kind==='AuraCard') expect(g.auras.some(a=>a.name===eligible.name)).toBe(true);
  if(kind==='ArtifactCard') expect(g.artifacts.some(a=>(a as any)._srcCard?.id===eligible.id)).toBe(true);
});

function equip(g:Game,bearer:Token|Game['avatars'][1],name:string) {
  const art={name,id:name,kind:'Artifact' as const,owner:bearer.player,player:bearer.player,x:bearer.x,y:bearer.y,region:bearer.region,carriedBy:bearer.id};
  g.artifacts.push(art);
  return art;
}
it.each([['normal',1],['alternate',5]] as const)('De Vermis permits the %s method, not an automatic five-mana ceiling',async(method,cost)=>{
  const g=game(), av=g.avatars[1];equip(g,av,'De Vermis Mysteriis');
  const card={...lootUnit(),cost:1,threshold:{}};
  g.handSpells[1].push(card);
  (g as any)._pendingUnitMode={pid:1,cardId:card.id};
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{
    if(m.kind!=='single')throw Error(m.title);
    expect(m.options.map(o=>o.value)).toEqual(['normal',av.id]);m.resolve(method==='normal'?'normal':av.id);
  },()=>playUnitFromHand(g,1,1,1,'surface'));
  expect(availableMana(g,1)).toBe(before-cost);
  expect(g.board[1][1].units.some(u=>(u as any)._srcCard?.id===card.id)).toBe(true);
});
it('De Vermis applies a global tax after replacing cost, and only the chosen bearer can supply Philosopher’s Stone',async()=>{
  const g=game(), av=g.avatars[1], caster=token(g,'Scholar',0,2,{spellcaster:true});
  equip(g,caster,'De Vermis Mysteriis');equip(g,av,"Philosopher's Stone");
  const card={...lootUnit(),cost:1,threshold:{Water:5}};
  (g as any)._spellTax={1:1,2:0};
  g.handSpells[1].push(card);(g as any)._pendingUnitMode={pid:1,cardId:card.id};
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{
    if(m.kind!=='single')throw Error(m.title);
    expect(m.title).toBe('De Vermis Mysteriis');expect(m.options.map(o=>o.value)).toEqual([caster.id]);m.resolve(caster.id);
  },()=>playUnitFromHand(g,1,1,1,'surface'));
  expect(availableMana(g,1)).toBe(before-6);
});
it('De Vermis preview uses modified (5) for an expensive minion, ignores threshold only for the bearer, and rechecks a removed Tome',async()=>{
  const g=game(), av=g.avatars[1], book=equip(g,av,'De Vermis Mysteriis');equip(g,av,"Philosopher's Stone");
  const card={...lootUnit(),cost:50};
  g.handSpells[1].push(card);
  expect(isUnitSummonable(g,1,card)).toBe(true);
  (g as any)._pendingUnitMode={pid:1,cardId:card.id};
  const before=availableMana(g,1);
  await withModalQueueForTest(m=>{
    if(m.kind!=='single')throw Error(m.title);
    if(m.title==='De Vermis Mysteriis')m.resolve(av.id);
    else { g.artifacts.splice(g.artifacts.indexOf(book),1); m.resolve(av.id); }
  },()=>playUnitFromHand(g,1,1,1,'surface'));
  expect(availableMana(g,1)).toBe(before);expect(g.handSpells[1]).toContain(card);
  expect(isUnitSummonable(g,1,card)).toBe(false);
});
it('replays the De Vermis FAQ: Harbinger and a Philosopher’s Stone reduce an off-threshold minion to three',async()=>{
  const g=game(),av=g.avatars[1],card={...lootUnit(),cost:2};
  av.name='Harbinger'; (av as any)._harbingerSquares=[{x:1,y:1}];
  equip(g,av,'De Vermis Mysteriis');equip(g,av,"Philosopher's Stone");g.handSpells[1].push(card);
  const before=availableMana(g,1);
  await withModalQueueForTest(q=>{
    if(q.kind!=='single')throw Error(q.title);
    expect(q.options.map(o=>o.value)).toEqual([av.id]);q.resolve(av.id);
  },async()=>{activateAvatarSecondaryForTest(g,1);await vi.waitFor(()=>expect(g.handSpells[1]).not.toContain(card));});
  expect(availableMana(g,1)).toBe(before-3);
  expect(g.board[1][1].units.some(u=>(u as any)._srcCard?.id===card.id)).toBe(true);
});
it('Dhol permits the player to set bottom order when no revealed spell meets threshold',async()=>{
  const g=game(), av=g.avatars[1],chants=magic('Dhol Chants',2);
  token(g,'Recruit',av.x,av.y);
  const a={...magic('Earthquake',4),threshold:{Earth:4}}, b={...magic('Dispel',3),threshold:{Water:1}}, c=magic('Remaining',1);
  g.decks[1].spellbook=[a,b,c];g.handSpells[1].push(chants);
  await withModalQueueForTest(q=>{
    if(q.kind==='confirm')q.resolve(true);
    else if(q.kind==='multi')q.resolve(q.options.map(o=>o.value));
    else if(q.kind==='single'){expect(q.title).toContain('Bottom order');q.resolve(b.id);}
  },()=>beginCastFromHand(g,1,chants.id));
  expect(g.decks[1].spellbook).toEqual([c,b,a]);
  expect(g.cemetery[1]).toEqual([chants]);
});
it.each([false,true])('Deathspeaker chooses either cemetery and a legal site, retaining threshold and resolving Genesis before releasing its copy (Door=%s)',async door=>{
  const g=game(),av=g.avatars[1];av.name='Deathspeaker';av.deathsDoor=door;
  const own={...lootUnit(),id:'own',threshold:{}},dead={...lootUnit(),name:'Archangel Raphael',power:6,id:'fallen',cost:4,threshold:{Fire:2}},
    forbidden={...lootUnit(),id:'threshold'};
  g.cemetery[1].push(own,forbidden);g.cemetery[2].push(dead);
  const before=availableMana(g,1);
  await withModalQueueForTest(q=>{
    if(q.kind!=='single')throw Error(q.title);
    if(q.title==='Deathspeaker'){
      expect(q.options.map(o=>o.value)).toEqual([own.id,dead.id]);q.resolve(dead.id);
    } else {
      expect(g.board[1][1].units.some(u=>u.name===dead.name)).toBe(true);
      expect(g.banished[2].map(c=>c.id)).toContain(dead.id);
      q.resolve('ward:2');
    }
  },async()=>{
    expect(await prepareDeathspeaker(g,1)).toBe(true);
    await playUnitFromHand(g,1,1,1,'surface');
  });
  expect(availableMana(g,1)).toBe(before-(door?0:4));
  expect(g.avatars[2]).toHaveProperty('_ward',1);
  expect(g.board[1][1].units.some(u=>u.name===dead.name)).toBe(false);
  expect(g.cemetery[2]).toEqual([]);
  expect(g.cemetery[1]).toEqual([own,forbidden]);
  expect(g.banished[2]).toEqual([dead]);expect(g.banished[1]).toHaveLength(1);
  expect(g.banished[1][0]).toMatchObject({name:dead.name,_tokenCard:true});
  expect(await prepareDeathspeaker(g,1)).toBe(false);
});
it('Deathspeaker cannot spend its charge or banish a card on cancelled selection, illegal placement, or a vanished original',async()=>{
  const g=game();g.avatars[1].name='Deathspeaker';const dead={...lootUnit(),threshold:{}};g.cemetery[2].push(dead);
  g.board[1][1].site!.controller=2;
  const before=availableMana(g,1);
  await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(null);},async()=>expect(await prepareDeathspeaker(g,1)).toBe(false));
  await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(dead.id);},()=>prepareDeathspeaker(g,1));
  await playUnitFromHand(g,1,1,1,'surface');
  expect(g.cemetery[2]).toEqual([dead]);g.cemetery[2]=[];
  await playUnitFromHand(g,1,0,0,'surface');
  expect(g.banished[1]).toEqual([]);expect(g.banished[2]).toEqual([]);expect(availableMana(g,1)).toBe(before);
  expect((g as any)._deathspeakerUsed?.[1]).not.toBe(true);
});
it('Chaoswish uses distinct catalog spells, chooses the caster before the random replacement, and offers immediate alternating copies without changing turn',async()=>{
  const g=game(), mage=token(g,'My spellcaster',0,2,{spellcaster:true});
  equip(g,g.avatars[1],'Kythera Mechanism');
  const unit={...lootUnit(),cost:99},aura={...lootAura(),cost:99},m={...magic('Burning Hands',99),threshold:{Water:9}},inDeck=magic('Not in catalog',3);
  g.decks[1].spellbook=[inDeck];g.decks[2].spellbook=[];
  const before=availableMana(g,1), life=g.avatars[2].life;
  const events:string[]=[];
  let rolls=0,offers=0;
  await withModalQueueForTest(q=>{
    expect(g.turn).toBe(1);
    if(q.kind==='confirm'){
      expect(q.title).toBe('Copy Chaoswish?');events.push('offer');q.resolve(offers++===0);
    }else if(q.kind==='single'){
      if(q.title==='Select Spellcaster'){events.push('caster');q.resolve(q.options.find(o=>o.label.includes(mage.name))?.value??q.options[0].value);}
      else if(q.title==='Kythera Mechanism'){
        events.push('roll');expect(q.options.map(o=>o.label)).toEqual([unit.name,aura.name,m.name]);
        q.resolve(rolls++===0?0:2);
      }else if(q.title.includes('Chaoswish — ')){q.resolve(q.options.find(o=>o.value==='0,1')?.value??q.options[0].value);}
      else {q.resolve(q.options[0].value);}
    }
  },()=>resolveChaoswishChain(g,1,[unit,aura,m,{...unit,id:'duplicate-printing'}]));
  expect(events).toEqual(['caster','roll','offer','roll','offer']);
  expect(g.board[1][0].units.some(u=>u.name===unit.name&&(u as any)._srcCard?._tokenCard)).toBe(true);
  expect(g.cemetery[2]).toEqual([]);expect(g.banished[2]).toContainEqual(expect.objectContaining({name:m.name,_tokenCard:true}));
  expect(g.decks[1].spellbook).toEqual([inDeck]); expect(g.decks[2].spellbook).toEqual([]);
  expect(g.avatars[2].life).toBe(life);expect(availableMana(g,1)).toBe(before);
});
it('Chaoswish still offers the next player a copy when the randomly generated spell has no legal target',async()=>{
  const g=game();const spell=magic('Backstab',2);
  let offers=0;
  await withModalQueueForTest(q=>{
    if(q.kind==='confirm'){expect(q.title).toBe('Copy Chaoswish?');offers++;q.resolve(false);}
    else throw Error(q.title);
  },()=>resolveChaoswishChain(g,1,[spell]));
  expect(offers).toBe(1);expect(g.cemetery[1]).toEqual([]);expect(g.handSpells[1]).toEqual([]);
});
it('Chaoswish can cast Craterize with neither an Atlas discard nor threshold',async()=>{
  const g=game();g.board[3][4].site=null;
  const crater={...magic('Craterize',100),element:'Earth' as const,threshold:{Earth:3}};
  await withModalQueueForTest(q=>{
    if(q.kind==='confirm')q.resolve(false);
    else if(q.kind==='single')q.resolve(q.options.find(o=>o.value==='0,0')?.value??q.options[0].value);
  },()=>resolveChaoswishChain(g,1,[crater]));
  expect(g.board[0][0].site?.rubble).toBe(true);
  expect(g.handAtlas[1]).toHaveLength(0);
  expect(g.banished[1].some(c=>c.name==='Craterize')).toBe(true);
});
