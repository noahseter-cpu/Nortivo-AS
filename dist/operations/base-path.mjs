// This value comes only from the entry HTML, never from a URL or record.
export function safeBasePath(value=''){
  if(value===''||value==='/')return '';
  if(typeof value!=='string'||!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value))throw new TypeError('Invalid operations base path.');
  return value;
}
export function basePathFromDocument(doc=globalThis.document){
  try{return safeBasePath(doc?.documentElement?.dataset?.operationsBase||'');}catch{return '';}
}
export const terminalBasePath=basePathFromDocument();
export const terminalPath=path=>terminalBasePath+path;
export function requestPath(path,basePath=terminalBasePath){
  const base=safeBasePath(basePath);
  if(typeof path!=='string'||path.includes('\\')||path.includes('#'))throw new TypeError('Invalid operations request path.');
  const pathname=path.split('?')[0];
  if(pathname.includes('//')||pathname.split('/').some(part=>part==='.'||part==='..')||/%(?:2e|2f|5c)/i.test(pathname))throw new TypeError('Invalid operations request path.');
  if(base&&(path.startsWith(base+'/api/')||path.startsWith(base+'/demo/api/')))return path;
  if(path.startsWith('/api/')||path.startsWith('/demo/api/'))return base+path;
  throw new TypeError('Requests must remain inside the operations API.');
}
