// Only the local Cesium classic bundle and geographic JPEG pyramid are used.
import {terminalPath} from './base-path.mjs';
const HOME = Object.freeze({longitude:11.586, latitude:35.524, height:4893057, heading:-2.373, pitch:-71.273});
export const MAX_CONNECTIONS = 48;
const tilePath=terminalPath('/assets/geography/tiles/{z}/{x}/{y}.jpg');

function point(place) {
  return place && Number.isFinite(place.lat) && Math.abs(place.lat)<=90 &&
    Number.isFinite(place.lon) && Math.abs(place.lon)<=180;
}
function boundTime(value, fallback) {
  if (value==null || value==='') return fallback;
  return typeof value==='number' ? value : Date.parse(value);
}
export function scopedEvents(events,{assetId,from,to}={}) {
  const start=boundTime(from,-Infinity), end=boundTime(to,Infinity);
  const result=[], ids=new Set();
  for (const event of Array.isArray(events)?events:[]) {
    if (!event || typeof event.id!=='string' || !event.id || ids.has(event.id)) continue;
    if (assetId && assetId!==event.assetId && assetId!==event.destination?.assetId) continue;
    if (start!==-Infinity || end!==Infinity) {
      const stamp=boundTime(event.observedAt,NaN);
      if (!(stamp>=start && stamp<=end)) continue;
    }
    ids.add(event.id);result.push(event);
  }
  return result;
}
export function chooseConnections(events,selected) {
  const groups=new Map();let eligibleCount=0;
  for(const event of events) {
    const a=event.source?.location,b=event.destination?.location;
    if(!point(a)||!point(b))continue;
    eligibleCount++;
    const key=JSON.stringify([a.lat,a.lon,event.assetId,b.lat,b.lon,event.evidenceKind]);
    const group=groups.get(key);
    if(!group)groups.set(key,{event,count:1});
    else{group.count++;if(event.id===selected)group.event=event;}
  }
  const all=[...groups.values()],visible=all.slice(0,MAX_CONNECTIONS);
  const active=all.find(g=>g.event.id===selected);
  if(active&&!visible.includes(active))visible[visible.length-1]=active;
  return {displayed:visible.map(g=>g.event),counts:new Map(visible.map(g=>[g.event.id,g.count])),
    eligibleCount,distinct:all.length};
}
const radians=deg=>deg*Math.PI/180, degrees=rad=>rad*180/Math.PI;
// In scaled WGS84 coordinates the ellipsoid is a unit sphere. The nearest
// point on the camera-to-anchor segment determines actual horizon visibility.
export function aboveHorizon(camera,anchor) {
  const dx=anchor.x-camera.x,dy=anchor.y-camera.y,dz=anchor.z-camera.z;
  const square=dx*dx+dy*dy+dz*dz;
  if(!square)return true;
  const t=-(camera.x*dx+camera.y*dy+camera.z*dz)/square;
  if(t<=0||t>=1)return true;
  const x=camera.x+t*dx,y=camera.y+t*dy,z=camera.z+t*dz;
  return x*x+y*y+z*z>=1-1e-10;
}
// Three DOM nodes retain ordinary browser text shaping across scopes. Their
// anchors use the same projected world positions as the Cesium rings and curve.
export function placeAnnotations(nodes,anchors,camera,project,viewport) {
  const {width,height,obstacles=[]}=viewport;
  const projected=nodes.map((label,i)=>{
    const anchor=anchors?.[i],at=anchor&&aboveHorizon(camera,anchor.horizon)?project(anchor.world):null;
    const visible=at&&Number.isFinite(at.x)&&Number.isFinite(at.y)&&at.x>=0&&at.x<=width&&at.y>=0&&at.y<=height;
    const text=visible?anchor.text:'';
    if(label.textContent!==text)label.textContent=text;
    if(label.hidden!==!visible)label.hidden=!visible;
    // Cesium reuses a single Cartesian2 object across projections.
    return visible?{x:at.x,y:at.y}:null;
  });
  const boxes=projected.map((at,i)=>at&&({...at,w:nodes[i].offsetWidth,h:nodes[i].offsetHeight}));
  const positions=layoutLabels(boxes,width,height,obstacles);
  nodes.forEach((label,i)=>{
    const at=positions[i],visibility=at?'':'hidden';
    if(label.style.visibility!==visibility)label.style.visibility=visibility;
    if(!at)return;
    const transform='translate('+at.left+'px,'+at.centerY+'px) translateY(-50%)';
    if(label.style.transform!==transform)label.style.transform=transform;
  });
  return projected;
}
// Fit the actionable badge first, then place each city on the nearest clear
// side of its marker. Keep the geometry fixed even if no label will fit.
export function layoutLabels(boxes,width,height,obstacles=[]){
  const taken=[...obstacles],positions=boxes.map(()=>null);
  for(const i of [2,0,1]){
    const box=boxes[i];
    if(!box)continue;
    const {x,y,w,h}=box;
    const gap=i===2?15:14;
    const near=Math.max(3,Math.min(height-h-3,y-h/2+(i===2?7:0)));
    const middle=Math.max(4,Math.min(width-w-4,x-w/2));
    const candidates=[[x+gap,near],[x-w-gap,near],[middle,y-h-gap],[middle,y+gap],
      [middle,y-h-gap-6],[middle,y+gap+6]];
    for(const [left,top] of candidates){
      const right=left+w,bottom=top+h;
      if(left<3||top<3||right>width-3||bottom>height-3)continue;
      if(taken.some(t=>left<t.right+3&&right>t.left-3&&top<t.bottom+3&&bottom>t.top-3))continue;
      taken.push({left,top,right,bottom});
      positions[i]={left:Math.round(left),centerY:Math.round(top+h/2)};
      break;
    }
  }
  return positions;
}

function direction(place) {
  const p=radians(place.lat), l=radians(place.lon);
  return [Math.cos(p)*Math.cos(l),Math.cos(p)*Math.sin(l),Math.sin(p)];
}
// Interpolate on the sphere, keeping antimeridian crossings and the horizon geographic.
// Antipodal points have no unique shortest bearing; use a stable perpendicular for drawing.
export function geographicArc(a,b,segments=32) {
  const start=direction(a), end=direction(b);
  const dot=Math.max(-1,Math.min(1,start.reduce((s,v,i)=>s+v*end[i],0)));
  const angle=Math.acos(dot);
  let tangent=end.map((v,i)=>v-dot*start[i]);
  if(Math.hypot(...tangent)<1e-8) {
    const axis=Math.abs(start[2])<0.8?[0,0,1]:[0,1,0];
    const along=start.reduce((s,v,i)=>s+v*axis[i],0);
    tangent=axis.map((v,i)=>v-along*start[i]);
  }
  const length=Math.hypot(...tangent);
  tangent=tangent.map(v=>v/length);
  const rise=Math.min(150000,angle*6371000*0.055);
  return Array.from({length:segments+1},(_,i)=>{
    const f=i/segments, theta=f*angle;
    const v=i===segments?end:start.map((x,j)=>x*Math.cos(theta)+tangent[j]*Math.sin(theta));
    return {lon:degrees(Math.atan2(v[1],v[0])),lat:degrees(Math.asin(Math.max(-1,Math.min(1,v[2])))),height:2400+rise*Math.sin(f*Math.PI)};
  });
}
function caption(place,alternate) {
  return String(place.label||alternate).split(',')[0].slice(0,35);
}
function outcome(text) {
  const normalized=String(text||'').replace(/[_-]+/g,' ').slice(0,32);
  return normalized?normalized[0].toUpperCase()+normalized.slice(1):'';
}
function styleSignature(event) {
  const a=event.source.location,b=event.destination.location;
  return JSON.stringify([a.lat,a.lon,a.label,b.lat,b.lon,b.label,event.incidentId,event.outcome,event.evidenceKind]);
}
function node(tag,text) {
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  return el;
}
// A static sky behind the transparent globe. It does not consume Cesium render
// frames, cover the terrain or contribute points to the incident layer.
function nightSky(){
  const sky=node('canvas');
  sky.className='night-sky';
  sky.setAttribute('aria-hidden','true');
  sky.width=2048;sky.height=1320;
  const g=sky.getContext('2d');
  if(!g)return sky;
  let seed=100;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<2200;i++){
    const x=rand()*sky.width,y=rand()*sky.height,size=Math.pow(rand(),6);
    g.globalAlpha=.15+rand()*.56;
    g.fillStyle=i%6?'#d4e6ff':'#fff7e5';
    g.beginPath();g.arc(x,y,.57+size*1.4,0,2*Math.PI);g.fill();
    if(size>.95){
      const halo=g.createRadialGradient(x,y,0,x,y,16);
      halo.addColorStop(0,'#d1e7ff');halo.addColorStop(.18,'#8cc6ff54');halo.addColorStop(1,'#8cc6ff00');
      g.fillStyle=halo;g.fillRect(x-16,y-16,32,32);
    }
  }
  return sky;
}

// Keep the original night atlas and city lights. The rim is based on the
// eye-to-surface angle, so it stays on the real horizon at every camera angle.
const nightMaterial=`
  czm_material czm_getMaterial(czm_materialInput surface) {
    czm_material m = czm_getDefaultMaterial(surface);
    vec3 earth = texture(image, surface.st).rgb;
    float facing = clamp(dot(normalize(surface.normalEC),normalize(surface.positionToEyeEC)),0.0,1.0);
    float haze = pow(1.0-facing, 3.0);
    float rim = pow(1.0-facing, 23.0);
    float city = smoothstep(0.035,0.23,earth.r-earth.b) * smoothstep(0.2,0.85,earth.r);
    float land = dot(earth,vec3(0.34,0.53,0.13));
    vec3 atlas = vec3(0.63,0.84,1.06)*pow(land,1.18)+vec3(0.002,0.015,0.037);
    m.diffuse = atlas*(1.0-0.28*haze) + vec3(0.12,0.27,0.45)*haze
        + vec3(0.54,0.83,1.0)*rim + vec3(1.0,0.59,0.22)*city;
    m.alpha = 1.0;
    return m;
  }
`;
// Cesium's built WGS84 RectangleGeometry supplies geodetic positions, normals, UVs and
// horizon clipping. Build local rectangles synchronously; this also works in embedded
// WebGL browsers where module workers never start. Only public basemap imagery is fetched.
class LocalEarthSurface {
  constructor(scene,onError) {
    this.scene=scene;this.onError=onError;this.tiles=new Map();
    this.scheme=new globalThis.Cesium.GeographicTilingScheme();
    this.removeMove=scene.camera.moveEnd.addEventListener(()=>this.update());
    this.update();
  }
  update(){
    const C=globalThis.Cesium,view=this.scene.camera.computeViewRectangle(C.Ellipsoid.WGS84);
    const needed=new Set();
    const ensure=(x,y,z)=>{
      const key=z+'/'+x+'/'+y;needed.add(key);
      if(!this.tiles.has(key))this.load(key,x,y,z);
    };
    ensure(0,0,0);ensure(1,0,0);
    if(view){
      const cells=level=>{
        const items=[];
        for(let x=0;x<this.scheme.getNumberOfXTilesAtLevel(level);x++){
          for(let y=0;y<this.scheme.getNumberOfYTilesAtLevel(level);y++){
            const bounds=this.scheme.tileXYToRectangle(x,y,level);
            if(C.Rectangle.intersection(bounds,view))items.push([x,y,level]);
          }
        }
        return items;
      };
      let region=cells(3);if(region.length>48)region=cells(2);
      for(const item of region)ensure(...item);
    }
    for(const [key,item] of this.tiles)if(!needed.has(key))this.remove(key,item);
  }
  load(key,x,y,z){
    const C=globalThis.Cesium,scene=this.scene,image=new Image();
    const item={image};this.tiles.set(key,item);
    image.decoding='async';
    image.onload=()=>{
      if(this.tiles.get(key)!==item)return;
      try{
        const rectangle=this.scheme.tileXYToRectangle(x,y,z);
        // Each imagery rectangle is mapped to the real ellipsoid. A tiny depth offset
        // keeps the detailed tile above its low-resolution global parent.
        const geom=C.RectangleGeometry.createGeometry(new C.RectangleGeometry({rectangle,ellipsoid:C.Ellipsoid.WGS84,
          height:z?520:0,granularity:radians(0.8),vertexFormat:C.EllipsoidSurfaceAppearance.VERTEX_FORMAT}));
        const material=new C.Material({fabric:{type:'KorvntNight',uniforms:{image:C.Material.DefaultImageId},source:nightMaterial},translucent:false});
        material.uniforms.image=image;
        item.material=material;
        item.primitive=scene.primitives.add(new C.Primitive({geometryInstances:new C.GeometryInstance({geometry:geom}),
          appearance:new C.EllipsoidSurfaceAppearance({material,flat:true,translucent:false,aboveGround:false}),
          asynchronous:false,allowPicking:false}));
        scene.requestRender();
      }catch{this.onError();}
    };
    image.onerror=this.onError;
    image.src=tilePath.replace('{z}',String(z)).replace('{x}',String(x)).replace('{y}',String(y));
  }
  remove(key,item){
    this.tiles.delete(key);item.image.onload=null;item.image.onerror=null;
    if(item.primitive)this.scene.primitives.remove(item.primitive);
    if(item.material&&!item.material.isDestroyed())item.material.destroy();
  }
  destroy(){
    this.removeMove();
    for(const [key,item] of this.tiles)this.remove(key,item);
  }
}
export class KorvntGlobe {
  constructor(container,{onSelect=()=>{},onState=()=>{}}={}) {
    this.container=container;this.onSelect=onSelect;this.onState=onState;
    this.events=[];this.entities=new Map();this.pickIds=new WeakMap();
    this.selected=null;this.disposed=false;this.generation=0;
    this.reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;
    this.open();
  }
  open() {
    if(this.disposed)return;
    this.release();this.fallbackList=null;const generation=++this.generation;
    const C=globalThis.Cesium;
    if(!C){this.fallback('The globe renderer is unavailable.');return;}
    const stage=node('div');stage.className='korvnt-geographic-canvas';
    stage.style.width='100%';stage.style.height='100%';this.container.replaceChildren(nightSky(),stage);
    try {
      C.buildModuleUrl.setBaseUrl(terminalPath('/vendor/cesium/'));
      C.CreditDisplay.cesiumCredit=new C.Credit('<a href="'+terminalPath('/assets/geography/credits.html')+'">CesiumJS</a>',true);
      // Custom WGS84 surface primitives use local imagery and no terrain or ion backend.
      this.viewer=new C.Viewer(stage,{
        globe:false,baseLayer:false,baseLayerPicker:false,
        geocoder:false,homeButton:false,sceneModePicker:false,navigationHelpButton:false,
        fullscreenButton:false,animation:false,timeline:false,selectionIndicator:false,infoBox:false,
        skyBox:false,scene3DOnly:true,shadows:false,shouldAnimate:false,showRenderLoopErrors:false,
        requestRenderMode:true,maximumRenderTimeChange:Infinity,msaaSamples:1,
        contextOptions:{webgl:{alpha:true,antialias:true,powerPreference:'low-power'}}
      });
      const viewer=this.viewer,scene=viewer.scene;
      scene.backgroundColor=C.Color.TRANSPARENT;
      viewer.resolutionScale=Math.min(1.75,globalThis.devicePixelRatio||1);
      scene.fog.enabled=false;scene.highDynamicRange=false;
      if(scene.skyAtmosphere){scene.skyAtmosphere.saturationShift=-0.85;scene.skyAtmosphere.brightnessShift=-0.55;scene.skyAtmosphere.atmosphereLightIntensity=4.0;}
      const controller=scene.screenSpaceCameraController;
      controller.minimumZoomDistance=180000;controller.maximumZoomDistance=16000000;
      controller.enableLook=false;controller.inertiaSpin=0.25;controller.inertiaTranslate=0.25;
      controller.inertiaZoom=0.22;controller.enableCollisionDetection=true;
      viewer.cesiumWidget.creditDisplay.addStaticCredit(new C.Credit('<a href="'+terminalPath('/assets/geography/credits.html')+'">Natural Earth · NASA Earth Observatory</a>',true));
      this.lines=scene.primitives.add(new C.PolylineCollection());
      viewer.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
      viewer.screenSpaceEventHandler.setInputAction(e=>{
        const id=this.pickIds.get(scene.pick(e.position)?.id);if(id)this.onSelect(id);
      },C.ScreenSpaceEventType.LEFT_CLICK);
      viewer.canvas.setAttribute('aria-label','Incident globe. Use the event ledger for keyboard selection.');
      const fail=()=>queueMicrotask(()=>{if(!this.disposed&&generation===this.generation)this.fallback('The graphics context is unavailable.');});
      this.removeError=scene.renderError.addEventListener(fail);
      const tileError=()=>queueMicrotask(()=>{if(!this.disposed&&generation===this.generation)this.fallback('The local basemap could not be loaded.');});
      this.contextListener=fail;viewer.canvas.addEventListener('webglcontextlost',fail);
      this.cameraScaled=new C.Cartesian3();
      this.removeHorizon=scene.preUpdate.addEventListener(()=>this.annotationVisibility());
      const labels=node('div');labels.className='korvnt-map-annotations';
      this.annotations=[node('span'),node('span'),node('button')];
      for(const item of this.annotations){item.hidden=true;labels.append(item);}
      const badge=this.annotations[2];badge.type='button';
      badge.addEventListener('click',()=>{if(this.selected)this.onSelect(this.selected);});
      this.halos=[node('i'),node('i')];
      for(const halo of this.halos){halo.hidden=true;halo.setAttribute('aria-hidden','true');labels.prepend(halo);}
      stage.append(labels);this.projected=new C.Cartesian2();
      this.removeAnnotationFrame=scene.postRender.addEventListener(()=>this.positionLabels());
      this.resizeObserver=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>this.resize());
      this.resizeObserver?.observe(this.container);
      this.home();this.surface=new LocalEarthSurface(scene,tileError);this.sync();
    }catch{this.fallback('This device could not open the 3D globe.');}
  }
  release() {
    this.resizeObserver?.disconnect();this.resizeObserver=null;
    this.removeError?.();this.removeError=null;
    this.removeHorizon?.();this.removeHorizon=null;
    this.removeAnnotationFrame?.();this.removeAnnotationFrame=null;this.annotations=null;this.halos=null;
    this.surface?.destroy();this.surface=null;
    if(this.viewer&&!this.viewer.isDestroyed()){
      if(this.contextListener)this.viewer.canvas.removeEventListener('webglcontextlost',this.contextListener);
      this.viewer.destroy();
    }
    this.viewer=null;this.lines=null;this.contextListener=null;
    this.entities.clear();this.pickIds=new WeakMap();
  }
  fallback(message) {
    this.generation++;this.release();this.unavailable=message;
    const section=node('section');section.className='korvnt-globe-fallback';
    section.setAttribute('aria-label','Geographic view unavailable');
    section.append(node('h2','Incident list'),node('p',message+' Select a recorded incident to inspect its evidence.'));
    const list=node('ul');this.fallbackList=list;section.append(list);
    const retry=node('button','Retry globe');retry.type='button';retry.addEventListener('click',()=>this.open());section.append(retry);
    this.container.replaceChildren(section);this.sync();
  }
  setEvents(events,options={}) {
    if(this.disposed)return;
    this.events=scopedEvents(events,options);
    const id=Object.hasOwn(options,'selectedId')?options.selectedId:this.selected;
    this.selected=this.events.some(e=>e.id===id)?id:null;
    this.sync();
  }
  select(id) {
    if(this.disposed)return;
    const next=this.events.some(e=>e.id===id)?id:null;
    if(next!==this.selected){this.selected=next;this.sync();}
  }
  sync() {
    if(this.disposed)return;
    const {displayed,eligibleCount,distinct,counts}=chooseConnections(this.events,this.selected);
    const state={available:Boolean(this.viewer),mode:this.viewer?'globe':'list',plotted:this.viewer?displayed.length:0,
      total:this.events.length,unknown:this.events.length-eligibleCount,grouped:eligibleCount-distinct,
      truncated:Math.max(0,distinct-displayed.length),
      message:this.viewer?'Local geographic basemap':this.unavailable};
    if(!this.viewer){
      const list=this.fallbackList;
      if(list){
        const nodes=this.events.map(e=>{
          const li=node('li'), button=node('button',e.title||e.id);
          button.type='button';button.setAttribute('aria-pressed',String(e.id===this.selected));button.addEventListener('click',()=>this.onSelect(e.id));
          const a=e.source?.location,b=e.destination?.location;
          li.append(button,node('small',point(a)&&point(b)?caption(a,'Source')+' → '+caption(b,'Destination'):'Location unavailable'));return li;
        });
        list.replaceChildren(...(nodes.length?nodes:[node('li','No incidents in this scope and time range.')]));
      }
    }else{
      const wanted=new Set(displayed.map(e=>e.id)), collection=this.viewer.entities;
      collection.suspendEvents();
      try{
        for(const [id,group] of this.entities)if(!wanted.has(id))this.removeGroup(id,group);
        for(const event of displayed){
          const signature=styleSignature(event);let group=this.entities.get(event.id);
          if(!group||group.signature!==signature){
            if(group)this.removeGroup(event.id,group);
            group=this.makeGroup(event,signature);this.entities.set(event.id,group);
          }
          const active=event.id===this.selected;
          const count=counts.get(event.id);
          if(group.active!==active||group.count!==count)this.paint(group,active,count);
        }
      }finally{collection.resumeEvents();}
      this.annotationVisibility();this.positionLabels();this.viewer.scene.requestRender();
    }
    const key=JSON.stringify(state);
    if(this.stateKey!==key){this.stateKey=key;this.onState(state);}
  }
  removeGroup(id,group) {
    for(const item of group.items)this.viewer.entities.remove(item);
    this.lines.remove(group.line);this.lines.remove(group.arrow);
    this.entities.delete(id);
  }
  annotationVisibility() {
    const group=this.entities.get(this.selected);
    if(!this.viewer||!group?.active)return;
    const C=globalThis.Cesium,camera=C.Ellipsoid.WGS84.transformPositionToScaledSpace(this.viewer.camera.positionWC,this.cameraScaled);
    for(let i=0;i<group.items.length;i++){
      const item=group.items[i],visible=aboveHorizon(camera,group.anchors[i].horizon);
      if(item.show!==visible)item.show=visible;
    }
  }
  positionLabels() {
    if(!this.viewer||!this.annotations)return;
    const group=this.entities.get(this.selected),scene=this.viewer.scene;
    const camera=globalThis.Cesium.Ellipsoid.WGS84.transformPositionToScaledSpace(this.viewer.camera.positionWC,this.cameraScaled);
    const rect=this.container.getBoundingClientRect();
    const obstacles=[this.container.querySelector('.cesium-viewer-bottom'),document.getElementById('map-tools'),document.getElementById('map-summary')]
      .filter(el=>el&&!el.hidden).map(el=>{
        const b=el.getBoundingClientRect();
        return {left:b.left-rect.left,top:b.top-rect.top,right:b.right-rect.left,bottom:b.bottom-rect.top};
      });
    const points=placeAnnotations(this.annotations,group?.active?group.anchors:null,camera,
      world=>scene.cartesianToCanvasCoordinates(world,this.projected),{width:rect.width,height:rect.height,obstacles});
    this.halos.forEach((halo,i)=>{
      const at=points[i];halo.hidden=!at;
      if(at)halo.style.transform='translate('+Math.round(at.x)+'px,'+Math.round(at.y)+'px)';
    });
  }
  makeGroup(event,signature) {
    const C=globalThis.Cesium,a=event.source.location,b=event.destination.location;
    const arc=geographicArc(a,b),coords=arc.map(p=>C.Cartesian3.fromDegrees(p.lon,p.lat,p.height));
    const add=options=>{const item=this.viewer.entities.add(options);this.pickIds.set(item,event.id);return item;};
    const color=hex=>C.Color.fromCssColorString(hex);
    const light=color('#f5f2e8'),halo=color('#101318'),ice=color('#dbf6ff');
    const dash={hypothesis:16,modeled:16,provider_reported:7}[event.evidenceKind];
    const target={};this.pickIds.set(target,event.id);
    const line=this.lines.add({id:target,positions:coords,width:1,material:C.Material.fromType(dash?'PolylineDash':'Color',
      {color:color('#a5afb4').withAlpha(.55),...(dash?{dashLength:dash}:{})})});
    const arrow=this.lines.add({id:target,show:false,positions:coords.slice(16,21),width:8,
      material:C.Material.fromType('PolylineArrow',{color:ice})});
    const source=add({position:coords[0],point:{pixelSize:5,color:halo,outlineColor:light,outlineWidth:1}});
    const dest=add({position:coords.at(-1),point:{pixelSize:5,color:light,outlineColor:halo,outlineWidth:1}});
    const basis={provider_reported:'Provider report',hypothesis:'Hypothesis',modeled:'Modeled'}[event.evidenceKind];
    const badgeText=[event.incidentId,outcome(event.outcome),basis].filter(Boolean).join(' · ');
    const scaled=p=>C.Ellipsoid.WGS84.transformPositionToScaledSpace(p);
    const anchors=[
      {world:coords[0],horizon:scaled(C.Cartesian3.fromDegrees(a.lon,a.lat)),text:caption(a,'Observed source')},
      {world:coords.at(-1),horizon:scaled(C.Cartesian3.fromDegrees(b.lon,b.lat)),text:caption(b,'Protected destination')},
      {world:coords[18],horizon:scaled(coords[18]),text:badgeText}
    ];
    return {signature,active:null,items:[source,dest],line,arrow,source,dest,anchors};
  }
  paint(group,active,count) {
    const C=globalThis.Cesium,col=s=>C.Color.fromCssColorString(s),ice=col('#8fddff'),quiet=col('#a4aeb5').withAlpha(.61);
    group.active=active;group.count=count;group.arrow.show=active;
    group.source.show=true;group.dest.show=true;
    group.source.point.disableDepthTestDistance=active?Infinity:0;group.dest.point.disableDepthTestDistance=active?Infinity:0;
    group.line.width=active?2.8:1+Math.min(1,Math.log2(count)*.25);
    group.line.material.uniforms.color=active?ice:quiet;
    group.source.point.pixelSize=active?11:4;group.dest.point.pixelSize=active?12:4;
    group.source.point.color=active?col('#0e3048'):col('#858f97');
    group.dest.point.color=active?ice:col('#aab2b9');
    group.source.point.outlineColor=active?ice:col('#32383d');group.dest.point.outlineColor=active?col('#eafaff'):col('#353b40');
    group.source.point.outlineWidth=active?2.5:1;group.dest.point.outlineWidth=active?2:1;
  }
  home() {
    const C=globalThis.Cesium,c=this.viewer.camera;
    c.cancelFlight();c.setView({destination:C.Cartesian3.fromDegrees(HOME.longitude,HOME.latitude,HOME.height),
      orientation:{heading:radians(HOME.heading),pitch:radians(HOME.pitch),roll:0}});
  }
  reset(){if(this.viewer){this.home();this.viewer.scene.requestRender();}}
  focusAsset(asset){
    if(!this.viewer||!point(asset?.location))return;
    const C=globalThis.Cesium,where=asset.location,c=this.viewer.camera;c.cancelFlight();
    const destination=C.Cartesian3.fromDegrees(where.lon,where.lat,3300000);
    const view={destination,orientation:{heading:0,pitch:-Math.PI/2,roll:0}};
    if(this.reduced)c.setView(view);else c.flyTo({...view,duration:.2});
    this.viewer.scene.requestRender();
  }
  zoomIn(){this.zoom(1);}
  zoomOut(){this.zoom(-1);}
  zoom(sign) {
    if(!this.viewer)return;
    const c=this.viewer.camera,controller=this.viewer.scene.screenSpaceCameraController,height=c.positionCartographic.height;
    if(sign>0)c.zoomIn(Math.max(0,Math.min(height*.26,height-controller.minimumZoomDistance)));
    else c.zoomOut(Math.max(0,Math.min(height*.34,controller.maximumZoomDistance-height)));
    this.viewer.scene.requestRender();
  }
  setReducedMotion(value){this.reduced=Boolean(value);if(this.reduced)this.viewer?.camera.cancelFlight();}
  resize(){if(this.viewer&&!this.disposed&&this.container.clientWidth&&this.container.clientHeight){this.viewer.resize();this.viewer.scene.requestRender();}}
  destroy(){if(this.disposed)return;this.disposed=true;this.generation++;this.release();this.events=[];this.fallbackList=null;this.container.replaceChildren();}
}
