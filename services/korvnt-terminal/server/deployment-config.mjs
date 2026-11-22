// Presentation/deployment configuration is never an authorization or membership grant.
const supported=['website-security','incident-map','support-tickets'];
const keys=(value,allowed)=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))throw Error('Unsupported deployment configuration.');
};
const text=(value,max=80)=>{
  if(typeof value!=='string'||!value.trim()||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error('Invalid configuration text.');
  return value.trim();
};
const ident=value=>{const v=text(value);if(!/^[a-zA-Z0-9_-]{1,80}$/.test(v))throw Error('Invalid configuration identifier.');return v;};
export function contrastOnSurface(color){
  if(!/^#[0-9a-f]{6}$/i.test(color))throw Error('Use a six-digit theme color.');
  const light=value=>{const c=[1,3,5].map(i=>parseInt(value.slice(i,i+2),16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
  const a=light(color),b=light('#111318');return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
export function validatedDeployment(orgId,input={}){
  ident(orgId);
  keys(input,['version','workspaceName','displayName','logo','accent','enabledModules','assetGroups','retention','workflow','reporting','deployment','rolePolicy']);
  if(input.version!==undefined&&input.version!==1)throw Error('Unsupported configuration version.');
  const workspaceName=text(input.workspaceName??(orgId==='operations'?'KORVNT Operations':'Customer security workspace'));
  const displayName=text(input.displayName??(orgId==='operations'?'KORVNT':'Customer organization'));
  const logo=input.logo??'/assets/core-symbol.svg';
  if(logo!=='/assets/core-symbol.svg')throw Error('Only the installed approved logo is supported in this release.');
  const accent=input.accent??'#e8c76a';if(contrastOnSurface(accent)<4.5)throw Error('Theme accent needs readable working-surface contrast.');
  const enabledModules=input.enabledModules??supported;
  if(!Array.isArray(enabledModules)||!enabledModules.length||enabledModules.length>supported.length||new Set(enabledModules).size!==enabledModules.length||enabledModules.some(v=>!supported.includes(v)))throw Error('Unsupported enabled modules.');
  const assetGroups=input.assetGroups??[];
  if(!Array.isArray(assetGroups)||assetGroups.length>32)throw Error('Too many asset groups.');
  const groups=assetGroups.map(g=>{
    keys(g,['id','label','assetIds']);if(!Array.isArray(g.assetIds)||g.assetIds.length>200||new Set(g.assetIds).size!==g.assetIds.length)throw Error('Invalid asset group.');
    return {id:ident(g.id),label:text(g.label),assetIds:g.assetIds.map(ident)};
  });
  if(new Set(groups.map(g=>g.id)).size!==groups.length)throw Error('Duplicate asset groups.');
  const retention=input.retention??{};keys(retention,['days','automatic']);
  const days=retention.days??30;if(!Number.isSafeInteger(days)||days<1||days>365||retention.automatic===true)throw Error('Retention needs a supported manual maintenance policy.');
  const workflow=input.workflow??{};keys(workflow,['ticketPriority']);
  const ticketPriority=workflow.ticketPriority??'normal';if(!['low','normal','high','urgent'].includes(ticketPriority))throw Error('Unsupported ticket priority.');
  const reporting=input.reporting??{};keys(reporting,['timeZone','currencyConversion']);
  if((reporting.timeZone??'UTC')!=='UTC'||reporting.currencyConversion===true)throw Error('Only UTC and separate original currencies are supported.');
  const deployment=input.deployment??{};keys(deployment,['model','remoteAccess']);
  if((deployment.model??'node-sqlite')!=='node-sqlite'||deployment.remoteAccess===true)throw Error('This release supports the private local Node/SQLite model.');
  const rolePolicy=input.rolePolicy??{};keys(rolePolicy,['defaultRole','managedAccess']);
  if((rolePolicy.defaultRole??'viewer')!=='viewer'||(rolePolicy.managedAccess??'explicit-expiring-grants')!=='explicit-expiring-grants')throw Error('Role configuration cannot expand access.');
  return {version:1,workspaceName,displayName,logo,accent:accent.toLowerCase(),enabledModules:[...enabledModules],assetGroups:groups,
    retention:{days,automatic:false},workflow:{ticketPriority},reporting:{timeZone:'UTC',currencyConversion:false},
    deployment:{model:'node-sqlite',remoteAccess:false},rolePolicy:{defaultRole:'viewer',managedAccess:'explicit-expiring-grants'}};
}
