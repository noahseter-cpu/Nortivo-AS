import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {KorvntGlobe,aboveHorizon,placeAnnotations,chooseConnections,geographicArc,MAX_CONNECTIONS,scopedEvents} from '../web/globe.mjs';

const frankfurt={lat:50.11,lon:8.68,label:'Frankfurt'},oslo={lat:59.91,lon:10.75,label:'Oslo'};
const event=(id,src=frankfurt,dst=oslo,extras={})=>({id,assetId:'api',source:{location:src},destination:{assetId:'api',location:dst},
  observedAt:'2026-11-19T12:00:00Z',title:'Event '+id,evidenceKind:'demo',...extras});
test('scope clears missing, duplicate and out-of-period records; unknown geography stays in the ledger',()=>{
  const events=[event('a'),event('a'),event('b',null),event('c',frankfurt,oslo,{observedAt:'2026-11-02T00:00:00Z'}),event('d',frankfurt,oslo,{assetId:'other',destination:{assetId:'other',location:oslo}})];
  const scope=scopedEvents(events,{assetId:'api',from:'2026-11-19',to:'2026-11-20'});
  assert.deepEqual(scope.map(e=>e.id),['a','b']);
  assert.deepEqual(chooseConnections(scope,'b').displayed.map(e=>e.id),['a']);
  assert.equal(scopedEvents(events,{from:'invalid'}).length,0);
  assert.equal(chooseConnections([event('invalid',{lat:null,lon:5}),event('invalid2',{lat:50,lon:181})]).eligibleCount,0);
});
test('coincident observations aggregate by direction, asset and evidence basis and keep selected identity',()=>{
  const list=[event('first'),event('second'),event('back',oslo,frankfurt),event('inferred',frankfurt,oslo,{evidenceKind:'hypothesis'})];
  const output=chooseConnections(list,'second');
  assert.equal(output.eligibleCount,4);assert.equal(output.distinct,3);
  assert.deepEqual(output.displayed.map(e=>e.id),['second','back','inferred']);assert.equal(output.counts.get('second'),2);
});
test('display cap preserves a selected event in a later group',()=>{
  const records=Array.from({length:65},(_,i)=>event('e'+i,{...frankfurt,lon:i}));
  const sample=chooseConnections(records,'e64');
  assert.equal(sample.displayed.length,MAX_CONNECTIONS);assert.ok(sample.displayed.some(e=>e.id==='e64'));
  assert.equal(new Set(sample.displayed.map(e=>e.id)).size,MAX_CONNECTIONS);
});
test('selected annotation stays legible on the visible side and disappears behind the ellipsoid',()=>{
  const camera={x:2,y:0,z:0},point=(x,y,z=0)=>({x,y,z});
  assert.equal(aboveHorizon(camera,point(1,0)),true);
  assert.equal(aboveHorizon(camera,point(.5,Math.sqrt(.75))),true);
  assert.equal(aboveHorizon(camera,point(0,1)),false);
  assert.equal(aboveHorizon(camera,point(-1,0)),false);
  assert.equal(aboveHorizon(point(-2,0),point(-1,0)),true);
});
test('routes follow the Earth across the dateline and remain finite at coincident and antipodal endpoints',()=>{
  const a={lat:25,lon:178},b={lat:27,lon:-175};
  const route=geographicArc(a,b);
  assert.ok(Math.abs(route[0].lat-a.lat)<1e-8&&Math.abs(route.at(-1).lon-b.lon)<1e-8);
  assert.ok(route.every(p=>Math.abs(p.lon)>170));
  assert.ok(route[16].height>route[0].height);
  for(const [start,end] of [[a,a],[{lat:0,lon:0},{lat:0,lon:180}],[{lat:90,lon:0},{lat:-90,lon:0}]]){
    assert.ok(geographicArc(start,end).every(p=>Object.values(p).every(Number.isFinite)));
  }
});
test('map text survives repeated organization selection and clears on scope exit or horizon occlusion',()=>{
  const nodes=Array.from({length:3},()=>({hidden:true,textContent:'',style:{},offsetWidth:120,offsetHeight:20}));
  const camera={x:2,y:0,z:0},viewport={width:430,height:630},world={x:412,y:150};
  const horizon={x:1,y:0,z:0},project=v=>v;
  const make=texts=>texts.map(text=>({world,horizon,text}));
  for(const prefix of ['Operations','Northline','Operations']){
    const words=['Frankfurt','Oslo',prefix+' · Blocked'];
    placeAnnotations(nodes,make(words),camera,project,viewport);
    assert.deepEqual(nodes.map(n=>n.textContent),words);
    assert.ok(nodes.every(n=>!n.hidden));
    assert.equal(nodes[2].style.transform,'translate(277px,157px) translateY(-50%)');
    placeAnnotations(nodes,null,camera,project,viewport);
    assert.ok(nodes.every(n=>n.hidden&&n.textContent===''));
  }
  const far=make(['hidden','hidden','hidden']).map(v=>({...v,horizon:{x:-1,y:0,z:0}}));
  placeAnnotations(nodes,far,camera,project,viewport);assert.ok(nodes.every(n=>n.hidden));
});
test('no-WebGL fallback supports selection, scoped replacement, empty states and disposal',()=>{
  class Node {
    constructor(tag){this.tag=tag;this.children=[];this.handlers={};this.attrs={};this.style={};}
    append(...items){this.children.push(...items);}
    replaceChildren(...items){this.children=items;}
    setAttribute(k,v){this.attrs[k]=v;}
    addEventListener(k,fn){this.handlers[k]=fn;}
  }
  const doc=globalThis.document;
  try{
    globalThis.document={createElement:tag=>new Node(tag)};
    const host=new Node('div'), selected=[],states=[];
    const globe=new KorvntGlobe(host,{onSelect:id=>selected.push(id),onState:s=>states.push(s)});
    globe.setEvents([event('a'),event('b',null)],{selectedId:'b'});
    const items=host.children[0].children[2].children;
    assert.equal(states.at(-1).mode,'list');assert.equal(states.at(-1).unknown,1);
    assert.equal(items.length,2);assert.equal(items[1].children[0].attrs['aria-pressed'],'true');
    items[1].children[0].handlers.click();assert.deepEqual(selected,['b']);
    globe.setEvents([]);assert.equal(host.children[0].children[2].children[0].textContent,'No incidents in this scope and time range.');
    globe.destroy();assert.equal(host.children.length,0);globe.setEvents([event('z')]);assert.equal(host.children.length,0);
  }finally{if(doc===undefined)delete globalThis.document;else globalThis.document=doc;}
});
test('the complete 512-pixel four-level local imagery pyramid is present',async()=>{
  for(let z=0;z<=3;z++){
    const cols=2**(z+1),rows=2**z,base=new URL('../web/assets/geography/tiles/'+z+'/',import.meta.url);
    assert.equal((await readdir(base)).length,cols);
    for(let x=0;x<cols;x++){
      assert.equal((await readdir(new URL(x+'/',base))).length,rows);
      for(let y=0;y<rows;y++){
        const file=await readFile(new URL(x+'/'+y+'.jpg',base));
        assert.equal(file.readUInt16BE(0),0xffd8);assert.equal(file.readUInt16BE(file.length-2),0xffd9);
        const frame=file.indexOf(Buffer.from([0xff,0xc0]));assert.ok(frame>0);
        assert.equal(file.readUInt16BE(frame+5),512);assert.equal(file.readUInt16BE(frame+7),512);
      }
    }
  }
});

test('projected endpoint labels avoid the map controls on a small screen',async()=>{
  const {layoutLabels}=await import('../web/globe.mjs');
  const blocked={left:0,top:0,right:148,bottom:48};
  const labels=layoutLabels([{x:72,y:33,w:56,h:16},{x:100,y:111,w:50,h:16},{x:130,y:84,w:125,h:24}],320,184,[blocked]);
  assert.equal(labels.length,3);
  assert.ok(labels[0].centerY-8>blocked.bottom);
  assert.ok(labels[2].left+125<=320);
});
