// A single bounded timer; a changed scope or hidden page also cancels its read.
export class VisibleRefresh {
  constructor({refresh,cancel=()=>{},delay=45000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
    if(!Number.isFinite(delay)||delay<30000||delay>60000)throw new RangeError('Refresh must be between 30 and 60 seconds.');
    Object.assign(this,{refresh,cancel,delay,setTimer,clearTimer});this.scope=null;this.timer=null;this.generation=0;
  }
  update({enabled,scope}){
    if(enabled&&scope===this.scope)return;
    this.stop();if(!enabled)return;
    this.scope=scope;this.schedule(this.generation);
  }
  schedule(generation){
    this.timer=this.setTimer(async()=>{
      if(generation!==this.generation||this.scope===null)return;
      this.timer=null;
      try{await this.refresh({scope:this.scope,isCurrent:()=>generation===this.generation&&this.scope!==null});}
      finally{if(generation===this.generation&&this.scope!==null)this.schedule(generation);}
    },this.delay);
  }
  stop(){this.generation++;if(this.timer!==null)this.clearTimer(this.timer);this.timer=null;this.scope=null;this.cancel();}
}
export function latestScopeQuery({type='',focusAsset='',hours=24},now=Date.now()){
  const params=new URLSearchParams();if(type)params.set('type',type);if(focusAsset)params.set('asset',focusAsset);
  if([6,168,720].includes(hours)){params.set('from',new Date(now-hours*3600000).toISOString());params.set('to',new Date(now).toISOString());}
  return params.size?'?'+params:'';
}
export function newRecordSummary(current,latest){
  const seen=new Set(current.events.map(event=>event.id));
  const ids=[...new Set(latest.events.filter(event=>!seen.has(event.id)).map(event=>event.id))];
  return {count:ids.length,partial:Boolean(latest.page?.hasMore),checkedThrough:latest.dataset.to};
}
