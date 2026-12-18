import {requestPath,terminalBasePath,safeBasePath} from './base-path.mjs';
export class ScopedClient {
  constructor(demo=false,transport=globalThis.fetch,{basePath=terminalBasePath}={}){this.demo=demo;this.fetch=transport;this.basePath=safeBasePath(basePath);this.generation=0;this.requests=new Map();this.organization='';this.csrf='';}
  cancel(slot){this.requests.get(slot)?.abort();this.requests.delete(slot);}
  switchScope(organization,csrf=''){
    this.generation++;for(const controller of this.requests.values())controller.abort();
    this.requests.clear();this.organization=organization;this.csrf=csrf;
  }
  path(suffix){return requestPath(this.demo?'/demo/api/'+suffix:'/api/organizations/'+encodeURIComponent(this.organization)+'/'+suffix,this.basePath);}
  async request(path,{body,slot,method=body?'POST':'GET'}={}){
    if(this.demo && method!=='GET')throw Error('The public demonstration is read-only.');
    const generation=this.generation,key=slot||Symbol('operation'),controller=new AbortController();
    this.requests.get(key)?.abort();this.requests.set(key,controller);
    const timeout=setTimeout(()=>controller.abort(new Error('The request timed out. Retry to confirm its result.')),20000);
    try{
      const headers={Accept:'application/json'};
      if(body){headers['Content-Type']='application/json';if(this.csrf)headers['X-CSRF-Token']=this.csrf;}
      const response=await this.fetch.call(globalThis,requestPath(path,this.basePath),{method,headers,body:body?JSON.stringify(body):undefined,cache:'no-store',credentials:this.demo?'omit':'same-origin',signal:controller.signal});
      let value;
      try{value=await response.json();}
      catch(cause){throw Object.assign(new Error('The operation could not be confirmed. Reload to check its status.',{cause}),{status:response.status});}
      controller.signal.throwIfAborted();
      if(!response.ok)throw Object.assign(new Error(value?.error?.message||(typeof value?.error==='string'?value.error:'')||value?.message||'The operation could not be confirmed.'),{status:response.status,code:value?.error?.code||value?.code});
      return value;
    }catch(error){
      // A cancelled request can fail while reading its body, after a newer scope has loaded.
      if(generation!==this.generation || this.requests.get(key)!==controller)throw new DOMException('Scope changed','AbortError');
      controller.signal.throwIfAborted();
      throw error;
    }finally{clearTimeout(timeout);if(this.requests.get(key)===controller)this.requests.delete(key);}
  }
}
export function visibleEvents(workspace,{type='',asset='',at=null}={}){
  const types=new Map(workspace.assets.map(a=>[a.id,a.type])),before=at==null?Infinity:Date.parse(at);
  return workspace.events.filter(e=>(!type||types.get(e.assetId)===type)&&(!asset||e.assetId===asset)&&Date.parse(e.observedAt)<=before);
}
export function firstEvent(events){
  return events.find(e=>e.incidentId==='INC-1048')||events.find(e=>e.source?.location?.label?.includes('Frankfurt')&&e.destination?.location?.label?.includes('Oslo'))||events[0];
}
export function anchorAfterWrite({demo,view,returnMap,at,anchor}){
  // Opening a case or writing its note must not advance the original map window.
  return demo || view==='map' || returnMap || at ? anchor : null;
}
export function rangeQuery(anchor,hours,type='',asset='',at=null){
  if(!anchor)return '';
  const end=new Date(anchor),start=new Date(+end-hours*3600000);
  const to=at?new Date(Math.max(+start,Math.min(+end,Date.parse(at)))):end;
  const params=new URLSearchParams({from:start.toISOString(),to:to.toISOString()});
  if(type)params.set('type',type);if(asset)params.set('asset',asset);return '?'+params;
}

