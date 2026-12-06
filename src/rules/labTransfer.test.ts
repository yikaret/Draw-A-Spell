import { describe,expect,it } from 'vitest';
import { endStartDraw, getArtifactCurrentPosition, judgeScenarioSettled, labCarriersAt, labPileCards, labSidePiles, labSourceIssue, labTransfer, labTransferIssue,
  startGameForTest, unitArrayAtRegion, withModalQueueForTest, type Card,type Game,type LabDestination,type LabSource } from '../App';
import { peekAuraSourceCard } from '../aura.helpers';
import { initializeTrapSite } from './traps';

const av:Extract<Card,{kind:'Avatar'}>={kind:'Avatar',name:'Sorcerer',id:'avatar-print',element:'Earth',code:'SORCERER',power:1,life:20};
const land=(id:string,water=false):Extract<Card,{kind:'Site'}>=>({kind:'Site',id,name:water?'Stream':'Valley',elements:[water?'Water':'Earth']});
const unit=(id:string,extra:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({
  id,kind:'Unit',name:'Ogre Goons',element:'Earth',power:3,cost:3,threshold:{Earth:1},spellcaster:undefined,...extra});
const art=(id:string,name='Magnetic Muzzle'):Extract<Card,{kind:'ArtifactCard'}>=>({kind:'ArtifactCard',id,name,cost:2});
const aura=(id:string,name='Flood'):Extract<Card,{kind:'AuraCard'}>=>({kind:'AuraCard',id,name,element:'Water',cost:3,threshold:{Water:2},effect:{flood:true}});
const magic=(id:string):Extract<Card,{kind:'Spell'}>=>({id,kind:'Spell',name:'Lightning Bolt',cost:2,element:'Air',threshold:{Air:1},spellCode:'LIGHTNING_BOLT'});
const at=(x:number,y:number,pid:1|2=1,region:'surface'|'underwater'|'underground'|'void'='surface'):Extract<LabDestination,{zone:'realm'}>=>({zone:'realm',pid,x,y,region});
const from=(zone:'hand'|'atlas'|'spellbook'|'cemetery'|'banished'|'collection',id:string,pid:1|2=1):LabSource=>({zone,pid,id});
const piece=(kind:'avatar'|'unit'|'site'|'artifact'|'aura',id:string):LabSource=>({zone:'realm',kind,id});
function use(g:Game,s:LabSource,d:LabDestination):Game{
  const r=labTransfer(g,s,d);if(!r.ok)throw Error(r.error);return r.game;
}
function start():Game {
  return startGameForTest({avatars:{1:{card:av},2:{card:av}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
}
function stageSite(g:Game,x:number,y:number,water=false):Game{
  return use(g,{zone:'catalog',card:land('template',water)},at(x,y));
}
describe('Rules Lab realm transfer gateway',()=>{
  it('moves one physical card across either player’s hand, draw piles, collection, cemetery and banished',()=>{
    let g=start();g.handAtlas[1].push(land('original'));g.decks[2].atlas.push(land('filler'));
    const original=structuredClone(g);
    expect(labTransferIssue(g,from('hand','original'),{zone:'spellbook',pid:2})).toMatch(/Atlas/);
    const draw=use(g,from('hand','original'),{zone:'atlas',pid:2,position:'bottom'});
    expect(g).toEqual(original);g=draw;
    expect(g.decks[2].atlas.map(c=>c.id)).toEqual(['filler','original']);
    g=use(g,from('atlas','original',2),{zone:'atlas',pid:2,position:'top'});
    g.turn=2;g.phase='Start';endStartDraw(g,2,'atlas');
    expect(g.handAtlas[2].map(c=>c.id)).toEqual(['original']);
    g=use(g,from('hand','original',2),{zone:'cemetery',pid:1});
    g=use(g,from('cemetery','original'),{zone:'banished',pid:2});
    g=use(g,from('banished','original',2),{zone:'collection',pid:1});
    expect(g.decks[1].collection).toEqual([expect.objectContaining({id:'original',_ownerPid:1})]);
    expect([...g.handAtlas[1],...g.handAtlas[2],...g.cemetery[1],...g.banished[2]].map(c=>c.id)).not.toContain('original');
  });
  it('preserves a face-down physical trap and forbids replacing an occupied or inhabited site',()=>{
    let g=start();g.handAtlas[2].push({...land('trap'),name:'Spike Trap',text:'Trap ① → Deal 1 damage.'});
    g=use(g,from('hand','trap',2),at(0,0,2));
    const id=g.board[0][0].site!.id;
    expect(g.board[0][0].site).toMatchObject({name:'Valley',trap:{faceDown:true,card:{id:'trap',name:'Spike Trap'}}});
    expect(labTransfer(g,{zone:'catalog',card:land('other')},at(0,0))).toMatchObject({ok:false});
    g=use(g,piece('site',id),at(1,0,2));
    expect(g.board[0][0].site).toBeNull();expect(g.board[0][1].site?.id).toBe(id);
    g=use(g,piece('site',id),{zone:'hand',pid:1});expect(g.handAtlas[1][0]).toMatchObject({id:'trap',name:'Spike Trap',_ownerPid:2});
    g=stageSite(g,g.avatars[1].x,g.avatars[1].y);
    const s=g.board[g.avatars[1].y][g.avatars[1].x].site!;
    expect(labSourceIssue(g,piece('site',s.id))).toMatch(/occupants/i);
    expect(labTransferIssue(g,piece('site',s.id),{zone:'atlas',pid:1})).toMatch(/occupants/i);
  });
  it('returns a copied face-down Trap as its physical Mirror Realm rather than a copy of the Trap',()=>{
    let g=start();g=use(g,{zone:'catalog',card:{...land('master'),name:'Mirror Realm'}},at(0,0));
    const mirror=g.board[0][0].site!;
    mirror.mirrorProfile={...land('face'),text:'Trap ③ → Reveal this site.',name:'Icicle Dome'};
    initializeTrapSite(mirror);
    expect(mirror.trap?.faceDown).toBe(true);
    g=use(g,piece('site',mirror.id),{zone:'hand',pid:2});
    expect(g.handAtlas[2][0]).toMatchObject({name:'Mirror Realm',_ownerPid:1});
    expect(g.handAtlas[2][0].id).not.toBe('master');expect(g.handAtlas[2][0].id).not.toBe('face');
  });
  it('stages and relocates real minions without Genesis, tap cost, Deathrite or a human decision',async()=>{
    let g=stageSite(stageSite(start(),0,0),1,0,true);
    g.handSpells[1].push(unit('wizard',{name:'Apprentice Wizard',deathriteText:'Draw a spell.',spellcaster:true}));
    g.decks[2].spellbook.push(magic('unseen'));
    await withModalQueueForTest(q=>{throw Error(q.title);},async()=>{
      g=use(g,from('hand','wizard'),at(0,0,2));const u=g.board[0][0].units[0];
      Object.assign(u,{tapped:true,damage:1});
      expect(g.decks[2].spellbook).toHaveLength(1);expect(g.handSpells[1]).toHaveLength(0);
      expect(labTransferIssue(g,piece('unit',u.id),at(1,0,2,'underground'))).toMatch(/region/i);
      g=use(g,piece('unit',u.id),at(1,0,2,'underwater'));
      expect(g.board[0][1].units[0]).toMatchObject({id:u.id,player:2,tapped:true,damage:1,region:'underwater'});
      g=use(g,piece('unit',u.id),{zone:'spellbook',pid:2,position:'top'});
      expect(g.decks[2].spellbook.map(c=>c.id)).toEqual(['wizard','unseen']);
      expect(g.decks[2].spellbook[0]).toMatchObject({_ownerPid:1});expect(g.cemetery[2]).toHaveLength(0);
      expect(g.board[0][1].units).toHaveLength(0);
    });
  });
  it('updates an aura’s coverage and physical card index without routing it through the cemetery',()=>{
    let g=start();g.handSpells[1].push(aura('flood'));g=use(g,from('hand','flood'),at(0,0,2));
    const a=g.auras[0];expect(judgeScenarioSettled(g)).toBe(true);
    expect(peekAuraSourceCard(g,a)).toMatchObject({id:'flood',_ownerPid:1});
    expect(g.board[1][1].auraIds).toContain(a.id);
    g=use(g,piece('aura',a.id),at(2,1,2));expect(g.board[1][1].auraIds).not.toContain(a.id);expect(g.board[2][3].auraIds).toContain(a.id);
    g=use(g,piece('aura',a.id),{zone:'banished',pid:1});expect(g.banished[1][0].id).toBe('flood');expect(g.auras).toHaveLength(0);
    expect(g.board.flat().every(c=>!c.auraIds.includes(a.id))).toBe(true);expect(peekAuraSourceCard(g,a)).toBeUndefined();
    expect(g.cemetery[1]).toHaveLength(0);
  });
  it('detaches gear at the old site if the bearer leaves, without duplicating the artifact',()=>{
    let g=stageSite(stageSite(start(),0,0),1,0);g.handSpells[1].push(art('gear'),unit('body'));
    g=use(g,from('hand','gear'),at(0,0));g=use(g,from('hand','body'),at(0,0));
    const a=g.artifacts[0],u=g.board[0][0].units[0];a.carriedBy=u.id;u.carrying.push(a.id);
    g=use(g,piece('unit',u.id),at(1,0));
    expect(g.artifacts[0]).toMatchObject({x:1,y:0,carriedBy:u.id});expect(g.board.flat().every(c=>c.artifacts.length===0)).toBe(true);
    g=use(g,piece('unit',u.id),{zone:'banished',pid:1});
    expect(g.board[0][1].artifacts.map(a=>a.id)).toEqual([a.id]);expect(g.artifacts[0].carriedBy).toBeNull();
    g=use(g,piece('artifact',a.id),{zone:'hand',pid:2});expect(g.artifacts).toHaveLength(0);expect(g.board[0][1].artifacts).toHaveLength(0);
    expect(g.handSpells[2][0]).toMatchObject({id:'gear',_ownerPid:1});
  });
  it('offers private hands even when empty and never strands their cards',()=>{
    let g=stageSite(start(),0,0);g.handSpells[1].push(unit('m',{name:'Morgana le Fay'}),art('o','Algor Omphalos'),magic('bolt'));
    g=use(g,from('hand','m'),at(0,0));g=use(g,from('hand','o'),at(0,0));
    const m=labSidePiles(g,1).find(p=>p.label.includes('Morgana'))!.zone, o=labSidePiles(g,1).find(p=>p.label.includes('Omphalos'))!.zone;
    g=use(g,from('hand','bolt'),{zone:m,pid:1});expect(labPileCards(g,1,m).map(c=>c.id)).toEqual(['bolt']);
    expect(labTransferIssue(g,piece('unit',g.board[0][0].units[0].id),{zone:'hand',pid:1})).toMatch(/private hand/i);
    g=use(g,{zone:m,pid:1,id:'bolt'},{zone:o,pid:1});expect(labPileCards(g,1,m)).toHaveLength(0);
    g=use(g,{zone:o,pid:1,id:'bolt'},{zone:'hand',pid:2});expect(g.handSpells[2][0].id).toBe('bolt');
    expect(labPileCards(g,1,o)).toHaveLength(0);
  });
  it('equips a portable artifact, changes bearers, and drops on the same tile without triggering gameplay',()=>{
    let g=stageSite(start(),0,0);
    for(const pid of [1,2] as const)g=use(g,{zone:'catalog',card:unit('body')},at(0,0,pid));
    const [first,second]=labCarriersAt(g,0,0,'surface');
    expect(labCarriersAt(g,0,0,'underground')).toHaveLength(0);
    const ground=at(0,0),equip={...ground,carrierId:first.id};
    g.handSpells[2].push(art('sling','Peacemaker Arbalest'));
    expect(labTransferIssue(g,from('hand','sling',2),{...equip,carrierId:second.id})).toMatch(/controlled/i);
    expect(labTransferIssue(g,{zone:'catalog',card:{...art('mon'),isMonument:true}},equip)).toMatch(/Monument/i);
    g=use(g,from('hand','sling',2),equip);
    const a=g.artifacts[0],src=piece('artifact',a.id);
    expect(a).toMatchObject({owner:2,player:1,carriedBy:first.id});
    expect(labTransferIssue(g,src,equip)).toMatch(/already carries/i);
    expect(g.board[0][0].artifacts).toHaveLength(0);expect(g.board[0][0].units[0].carrying).toEqual([a.id]);
    g=use(g,src,{...ground,pid:2,carrierId:second.id});
    expect(g.board[0][0].units.map(u=>u.carrying)).toEqual([[],[a.id]]);
    g=use(g,src,ground);expect(g.board[0][0].units.map(u=>u.carrying)).toEqual([[],[]]);
    expect(g.board[0][0].artifacts).toHaveLength(1);expect(g.artifacts[0]).toMatchObject({owner:2,carriedBy:null,player:null});
    expect(labTransferIssue(g,src,ground)).toMatch(/already there/i);
    g=use(g,src,{zone:'hand',pid:1});expect(g.handSpells[1][0]).toMatchObject({id:'sling',_ownerPid:2});
  });
  it('refuses running/pending matches and ordinary matches, and requires explicit Avatar replacement',()=>{
    let g=start();const target=at(0,0,1);const source:LabSource={zone:'catalog',card:{...av,name:'Waveshaper',code:'WAVESHAPER'}};
    expect(labTransferIssue(g,source,target)).toMatch(/confirm/i);
    const oldId=g.avatars[1].id;g=use(g,source,{...target,replaceAvatar:true});
    expect(g.avatars[1]).toMatchObject({id:oldId,name:'Waveshaper',life:20,x:0,y:0});
    expect(labTransferIssue(g,piece('avatar',oldId),{...target,borderDir:'N'})).toMatch(/already there/i);
    g=use(g,piece('avatar',oldId),at(1,1,1,'void'));expect(g.avatars[1].region).toBe('void');
    expect(g.decks[1].collection?.map(c=>c.name)).toEqual(['Sorcerer']);expect(g.board.flat().flatMap(c=>c.units).filter(u=>u.id===oldId)).toHaveLength(1);
    expect(labTransferIssue(g,piece('avatar',oldId),{zone:'hand',pid:1})).toMatch(/Avatar/i);
    Object.assign(g,{_pendingMoveMode:{pid:1,unitId:oldId}});
    expect(labSourceIssue(g,source)).toMatch(/pending/i);delete (g as Game&{_pendingMoveMode?:unknown})._pendingMoveMode;
    Object.assign(g,{_currentSpellCasting:true});expect(labSourceIssue(g,source)).toMatch(/pending/i);
    delete (g as Game&{_currentSpellCasting?:unknown})._currentSpellCasting;
    Object.assign(g,{_gmMode:{enabled:true,source:'test',rulesActive:true}});expect(labTransfer(g,source,{...target,replaceAvatar:true}).ok).toBe(false);
    Object.assign(g,{_gmMode:{enabled:true,source:'appeal',rulesActive:false}});expect(labTransfer(g,source,{...target,replaceAvatar:true}).ok).toBe(false);
  });
  it('preserves every footprint cell of an oversized minion; generated pieces never become physical cards',()=>{
    let g=start();for(let y=0;y<2;y++)for(let x=0;x<3;x++)g=stageSite(g,x,y);
    g.handSpells[1]=[unit('giant',{size2x2:true,name:'Mountain Giant'})];g=use(g,from('hand','giant'),at(0,0));
    const u=g.board[0][0].units[0],src=piece('unit',u.id);
    g=use(g,{zone:'catalog',card:art('gear')},{...at(1,1),carrierId:u.id});
    expect(getArtifactCurrentPosition(g,g.artifacts[0])).toMatchObject({x:1,y:1});
    g=use(g,src,at(1,0));expect(unitArrayAtRegion(g,0,0,'surface').some(v=>v.id===u.id)).toBe(false);
    expect(getArtifactCurrentPosition(g,g.artifacts[0])).toMatchObject({x:2,y:1});
    expect(unitArrayAtRegion(g,2,1,'surface').some(v=>v.id===u.id)).toBe(true);
    expect(labTransferIssue(g,src,at(4,3))).not.toBeNull();
    g=use(g,src,{zone:'cemetery',pid:1});
    expect(g.board[1][2].artifacts.map(a=>a.id)).toEqual([g.artifacts[0].id]);
    expect(g.cemetery[1].map(c=>c.id)).toEqual(['giant']);expect(g.board.flat().every(c=>!c.units.some(v=>v.id===u.id))).toBe(true);
    const sprite={...u,id:'sprite'};delete (sprite as typeof sprite&{_srcCard?:Card})._srcCard;g.board[0][0].units.push(sprite);
    expect(labTransferIssue(g,piece('unit','sprite'),{zone:'hand',pid:1})).toMatch(/generated/i);
    Object.assign(sprite,{_srcCard:{...unit('copy'),_tokenCard:true}});
    expect(labTransferIssue(g,piece('unit','sprite'),{zone:'cemetery',pid:2})).toMatch(/generated/i);
    Object.assign(sprite,{_swallowedBy:'bullfrog'});expect(labSourceIssue(g,piece('unit','sprite'))).toMatch(/linked/i);
  });
});
