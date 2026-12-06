import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {describeJudgeTile,startGameForTest,type Artifact,type Card,type Game,type Token} from '../App';
import {JudgeTileHit,JudgeTilePanel,placeJudgeTilePicker,type JudgeTileInfo} from './JudgeTilePanel';

function realm():Game {
  const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',element:'Air',code:'SORCERER',life:20,power:1});
  return startGameForTest({avatars:{1:{card:avatar('a')},2:{card:avatar('b')}},
    decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
}
const render=(tile:JudgeTileInfo)=>renderToStaticMarkup(<JudgeTilePanel tile={tile} onClose={()=>{}}
  onReceive={()=>{}} onEdit={()=>{}} onMove={()=>{}} onCatalog={()=>{}}/>);

describe('Rules Lab realm tile menu',()=>{
  it('marks each board edit button with the same numbered tile used by the dialog',()=>{
    const g=realm(),tile=describeJudgeTile(g,g.width-1,g.height-1);
    const html=renderToStaticMarkup(<JudgeTileHit number={tile.number} terrain={tile.terrain}/>);
    expect(html).toContain('data-judge-tile="20"');expect(html).toContain('aria-label="Edit tile 20: Void"');
    expect(html).toContain('aria-haspopup="dialog"');
  });
  it('uses the combat tile-action skin and vertical action rows inside a labelled native dialog',()=>{
    const tile=describeJudgeTile(realm(),0,0);
    const html=render(tile);
    expect(html).toContain('<dialog');expect(html).toContain('aria-modal="true"');
    expect(html).toContain('so-board-action-stack so-board-tile-actions');
    expect(html.match(/so-target-magnet-intent so-attack-stack-target/g)).toHaveLength(2);
    expect(html).toContain('Close tile menu');expect(html).toContain('Tile 1 · Void');
  });
  it('anchors beside actual tiles and keeps the stack inside phone, rotated and zoomed viewports',()=>{
    const phone={left:0,top:0,width:390,height:844},panel={width:256,height:190};
    expect(placeJudgeTilePicker({left:0,top:58,width:64,height:60},panel,phone)).toEqual({left:8,top:124});
    expect(placeJudgeTilePicker({left:326,top:742,width:64,height:60},panel,phone)).toEqual({left:126,top:546});
    // Short landscape: neither vertical edge can fit; take the right side.
    expect(placeJudgeTilePicker({left:200,top:170,width:60,height:54},{width:256,height:240},
      {left:0,top:0,width:844,height:390})).toEqual({left:266,top:77});
    // Zoomed viewport with too little room on every side: the menu must fit.
    const zoom={left:40,top:28,width:280,height:220};
    expect(placeJudgeTilePicker({left:122,top:126,width:48,height:48},{width:256,height:204},zoom))
      .toEqual({left:48,top:36});
  });
  it('offers only placement on empty void; does not offer unit, site, or pile operations without a source',()=>{
    const tile=describeJudgeTile(realm(),0,0);
    expect(tile).toEqual({number:1,terrain:'Void',pieces:[]});
    const html=render(tile);
    expect(html).toContain('From a zone or tile');
    expect(html).toContain('From catalog');
    expect(html).not.toMatch(/Minion state|Move piece|Untap|Relocate Avatar/);
  });
  it('exposes each physical occupant once, including subsurface cards, a carried artifact and an overlapping aura, without touching the board',()=>{
    const g=realm(), cell=g.board[1][1];
    cell.site={name:'Valley',id:'valley',type:'Site',controller:1,elements:['Earth'],isWater:false};
    const make=(id:string,region:Token['region']):Token=>({id,name:'Foot Soldier',kind:'Token',element:'Earth',player:1,
      region,power:1,x:1,y:1,tapped:false,carrying:[]});
    const guard=make('above','surface'),buried=make('below','underground');
    cell.units.push(guard,buried);
    const art:Artifact={kind:'Artifact',id:'art',name:'Iron Boots',x:0,y:1,region:'surface',owner:1,player:1,carriedBy:guard.id};
    guard.carrying.push(art.id);g.artifacts.push(art);
    const aura:Game['auras'][number]={kind:'Aura',id:'aura',name:'Test aura',player:2,cost:1,threshold:{},element:'Air',
      anchor:{x:0,y:0},shape:'2x2'};
    g.auras.push(aura);
    g.viewRegion='underground';
    const before=structuredClone(g),tile=describeJudgeTile(g,1,1);
    expect(tile.number).toBe(7);
    expect(tile.pieces.map(p=>p.source.id).sort()).toEqual(['above','art','aura','below','valley']);
    expect(tile.pieces[0]).toMatchObject({source:{id:'below',kind:'unit'},region:'underground'});
    expect(tile.pieces.find(p=>p.source.id==='art')?.description).toContain('carried by Foot Soldier');
    expect(tile.pieces.find(p=>p.source.id==='aura')?.description).toContain('from tile 1');
    expect(render(tile)).toContain('Summoned this turn');
    expect(g).toEqual(before);
  });
  it('shows a realm reposition action for an Avatar without displaying minion-state controls',()=>{
    const g=realm(),a=g.avatars[1];
    const html=render(describeJudgeTile(g,a.x,a.y));
    expect(html).toContain('Relocate Avatar');
    expect(html).not.toContain('Minion state');
  });
  it('labels otherwise identical copies separately so a judge can move the intended unit',()=>{
    const g=realm();
    const guard:Token={id:'guard',kind:'Token',name:'Foot Soldier',element:'Earth',player:1,power:1,tapped:false,
      carrying:[],region:'surface',x:1,y:1};
    g.board[1][1].units.push(guard,{...guard,id:'hurt',damage:1,tapped:true});
    const html=render(describeJudgeTile(g,1,1));
    expect(html).toContain('Foot Soldier #1 · P1 · Minion · surface · ready');
    expect(html).toContain('Foot Soldier #2 · P1 · Minion · surface · tapped · 1 damage');
  });
  it('lists an Infusion Factory Automaton only as its physical artifact, without hiding an unbound token',()=>{
    const g=realm(),cell=g.board[1][1];
    const binding={artifactId:'muzzle',tokenId:'automaton'};
    const unit:Token&{_infusionBinding:typeof binding}={kind:'Token',id:'automaton',name:'Magnetic Muzzle Automaton',
      player:1,element:'Earth',power:2,tapped:false,carrying:[],x:1,y:1,region:'surface',_infusionBinding:binding};
    const art:Artifact&{_infusionBinding:typeof binding}={kind:'Artifact',id:'muzzle',name:'Magnetic Muzzle',
      player:1,owner:1,x:1,y:1,region:'surface',_infusionBinding:binding};
    cell.units.push(unit,{...unit,id:'unbound'});cell.artifacts.push(art);g.artifacts.push(art);
    expect(describeJudgeTile(g,1,1).pieces.map(p=>p.source.id).sort()).toEqual(['muzzle','unbound']);
  });
});
