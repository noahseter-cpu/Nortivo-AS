import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile,writeFile,readdir,lstat,mkdir,mkdtemp,rename,rm} from 'node:fs/promises';
import {dirname,resolve,join,relative,sep,parse} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {datasetSymbol} from './korvnt-dataset-symbols.mjs';
import {safeBasePath} from '../services/korvnt-terminal/web/base-path.mjs';

const projectRoot=fileURLToPath(new URL('../',import.meta.url));
const webRoot=join(projectRoot,'services','korvnt-terminal','web');
const require=createRequire(import.meta.url);
const webFiles=['index.html','app.mjs','base-path.mjs','cesium-bootstrap.mjs','components.mjs','globe.mjs','icons.mjs','live-refresh.mjs','map-view.mjs','markets.mjs','styles.css','workspace-client.mjs'];
const assetTypes=new Set(['.ttf','.txt','.svg','.jpg','.css','.html','.json']);
const runtimeTypes=new Set(['.js','.css','.json','.png','.jpg','.jpeg','.gif','.svg','.wasm','.xml','.ktx2','.bin','.glb','.gltf','.woff','.woff2','.ttf','.txt']);
const marker='korvnt-operations-web';
const manifestName='terminal-manifest.json';
const extension=name=>name.slice(name.lastIndexOf('.')).toLowerCase();

async function filesUnder(directory,prefix=''){
  const result=[];
  for(const entry of await readdir(directory,{withFileTypes:true})){
    const name=prefix+entry.name;
    if(entry.isSymbolicLink())throw new Error('Public terminal assets cannot contain symbolic links.');
    if(entry.isDirectory())result.push(...await filesUnder(join(directory,entry.name),name+'/'));
    else if(entry.isFile())result.push(name);
  }
  return result.sort();
}
export function hostedEntry(source,basePath='/operations'){
  const base=safeBasePath(basePath);
  if(!source.includes('data-operations-base=""'))throw new Error('The operations base-path marker is missing.');
  return source.replace('data-operations-base=""','data-operations-base="'+base+'"').replace(/\b(href|src)="(\/(?:assets\/[A-Za-z0-9_./-]+|vendor\/cesium\/[A-Za-z0-9_./-]+|styles\.css|app\.mjs|cesium-bootstrap\.mjs))"/g,(_match,attribute,path)=>attribute+'="'+base+path+'"');
}
function defaultCesiumRoot(){
  // Production installs dependencies at the project root; the local console can
  // also keep its independent service installation.
  for(const from of [join(projectRoot,'services','korvnt-terminal'),projectRoot]){
    try{return join(dirname(require.resolve('cesium/package.json',{paths:[from]})),'Build','Cesium');}catch{}
  }
  throw new Error('Cesium 1.138.0 is required to build the operations globe. Run npm ci first.');
}
async function validateOutput(outputDir){
  const target=resolve(outputDir),local=relative(projectRoot,target);
  if(target===parse(target).root||target===resolve(projectRoot)||target===resolve(webRoot)||local==='services'||local.startsWith('services'+sep)||local==='scripts'||local.startsWith('scripts'+sep))throw new Error('Choose a dedicated terminal output directory.');
  try{
    const info=await lstat(target);if(!info.isDirectory()||info.isSymbolicLink())throw new Error('The terminal output must be a directory.');
  }catch(error){if(error.code==='ENOENT')return target;throw error;}
  try{
    const existing=JSON.parse(await readFile(join(target,manifestName),'utf8'));
    if(existing.application!==marker||!Array.isArray(existing.files))throw new Error('The existing terminal output is not a managed build.');
    const managed=new Set([...existing.files.map(file=>file.path),manifestName]);
    if((await filesUnder(target)).some(file=>!managed.has(file)))throw new Error('Unrecognized files exist in the terminal output.');
  }catch(error){if(error.code==='ENOENT')throw new Error('The existing terminal output is not a managed build.');throw error;}
  return target;
}
async function publishStage(stage,target){
  // Windows indexing and virus scanners can briefly retain newly written files.
  for(let attempt=0;;attempt++){
    try{await rename(stage,target);return;}
    catch(error){if(!['EPERM','EACCES','EBUSY','ENOTEMPTY'].includes(error.code)||attempt===5)throw error;await delay(50*2**attempt);}
  }
}
export async function buildKorvntTerminal({outputDir=join(projectRoot,'dist','operations'),basePath='/operations',cesiumRoot}={}){
  const base=safeBasePath(basePath),target=await validateOutput(outputDir),runtime=resolve(cesiumRoot||defaultCesiumRoot());
  const packageInfo=JSON.parse(await readFile(resolve(runtime,'..','..','package.json'),'utf8'));
  if(packageInfo.name!=='cesium'||packageInfo.version!=='1.138.0')throw new Error('The approved operations globe requires Cesium 1.138.0.');
  await mkdir(dirname(target),{recursive:true});
  const stage=await mkdtemp(join(dirname(target),'.korvnt-web-build-'));
  try{
    const output=new Map();
    for(const name of webFiles){
      const bytes=await readFile(join(webRoot,name));
      output.set(name,name==='index.html'?Buffer.from(hostedEntry(bytes.toString('utf8'),base)):bytes);
    }
    for(const name of await filesUnder(join(webRoot,'assets'))){
      if(!assetTypes.has(extension(name)))throw new Error('Unapproved public asset type: '+name);
      output.set('assets/'+name,await readFile(join(webRoot,'assets',...name.split('/'))));
    }
    // The hosted market desk uses the same dated, public snapshot as the homepage.
    const readings=await readFile(join(projectRoot,'scripts','korvnt-readings.json'));
    output.set('assets/market-readings.json',readings);
    for(const key of Object.keys(JSON.parse(readings).desks)){
      const svg=datasetSymbol(key).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ');
      output.set('assets/market-'+key+'.svg',Buffer.from(svg));
    }
    output.set('vendor/cesium/Cesium.js',await readFile(join(runtime,'Cesium.js')));
    for(const folder of ['Assets','Workers','ThirdParty','Widgets'])for(const name of await filesUnder(join(runtime,folder))){
      if(runtimeTypes.has(extension(name)))output.set('vendor/cesium/'+folder+'/'+name,await readFile(join(runtime,folder,...name.split('/'))));
    }
    const files=[];
    for(const [path,bytes] of [...output].sort(([a],[b])=>a.localeCompare(b))){
      const destination=join(stage,...path.split('/'));await mkdir(dirname(destination),{recursive:true});await writeFile(destination,bytes);
      files.push({path,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
    }
    const manifest={application:marker,basePath:base,cesiumVersion:packageInfo.version,files};
    await writeFile(join(stage,manifestName),JSON.stringify(manifest,null,2)+'\n');
    // `target` is the resolved, dedicated output verified above; source and project
    // directories are refused before this managed-build replacement.
    await rm(target,{recursive:true,force:true,maxRetries:3,retryDelay:100});await publishStage(stage,target);
    return {outputDir:target,...manifest};
  }catch(error){await rm(stage,{recursive:true,force:true});throw error;}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2),options={};
  for(let index=0;index<args.length;index++){
    const name=args[index],value=args[++index];
    if(name==='--output'&&value)options.outputDir=resolve(value);
    else if(name==='--base-path'&&value)options.basePath=value;
    else throw new Error('Usage: node scripts/build-korvnt-terminal.mjs [--output directory] [--base-path /operations]');
  }
  const result=await buildKorvntTerminal(options);
  console.log('Built operations terminal: '+result.files.length+' public files in '+result.outputDir);
}
