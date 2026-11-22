import {createHash} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdir,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const cache=process.env.KORVNT_GEOGRAPHY_CACHE || join(tmpdir(),'korvnt-geography-v1');
const out=fileURLToPath(new URL('../web/assets/geography/tiles/',import.meta.url));
const pinned='https://raw.githubusercontent.com/nvkelso/natural-earth-vector/f1890d9f152c896d250a77557a5751a93d494776/geojson/';
const sources=[
  ['relief.zip','https://naturalearth.s3.amazonaws.com/50m_raster/NE2_50M_SR_W.zip','7e0e07089b699a3cccad98dd1b2446390d8e3f8c5006359d477a329cebcafaa9'],
  ['lights.jpg','https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144897/BlackMarble_2016_3km_gray.jpg','3fbc8aae3529dc1ebfcf3aa9361bd3dfc11d19950a6af6d8ed2df61bd8b0134d'],
  ['coasts.geojson',pinned+'ne_50m_coastline.geojson','271f1c4c1908312bac6b29d158ea1356544beafc129f260005300913aa5ea283'],
  ['borders.geojson',pinned+'ne_50m_admin_0_boundary_lines_land.geojson','2faac4f6b34386f3d21b6e018cf151f241f00e5c936d44dd17d7d9bfb147fa48'],
];
await mkdir(cache,{recursive:true});
for(const [name,url,digest] of sources){
  const path=join(cache,name);
  if(!await stat(path).catch(()=>null)){
    const response=await fetch(url,{signal:AbortSignal.timeout(180000)});
    if(!response.ok || !response.body)throw Error('Could not download '+name);
    await pipeline(Readable.fromWeb(response.body),createWriteStream(path,{flags:'wx'}));
  }
  const hash=createHash('sha256');
  for await (const bytes of createReadStream(path))hash.update(bytes);
  if(hash.digest('hex')!==digest)throw Error('Source checksum mismatch for '+name+'. Remove the incomplete cached file before retrying.');
}
// Cartographic processing only. The downloaded files are images and GeoJSON, never programs.
const python=String.raw`
import json, shutil, sys, zipfile
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

cache, out = map(Path,sys.argv[1:])
Image.MAX_IMAGE_PIXELS = 100_000_000
width, height = 8192, 4096
size = width, height
with zipfile.ZipFile(cache / 'relief.zip') as archive, archive.open('NE2_50M_SR_W/NE2_50M_SR_W.tif') as src, (cache/'relief.tif').open('wb') as dst:
    shutil.copyfileobj(src,dst)
with Image.open(cache/'relief.tif') as source:
    relief = source.convert('RGB').resize(size,Image.Resampling.LANCZOS)
with Image.open(cache/'lights.jpg') as source:
    if source.size != (13500,6750):
        raise ValueError('Unexpected Black Marble extent')
    lights = source.convert('L').resize(size,Image.Resampling.LANCZOS)
local_mean = relief.convert('L').filter(ImageFilter.GaussianBlur(3))
atlas = Image.new('RGB', size)
for top in range(0,height,128):
    box=(0,top,width,min(top+128,height))
    rgb=np.asarray(relief.crop(box)).astype(np.float32)
    red,green,blue = rgb.transpose(2,0,1)
    lum=0.299*red+0.587*green+0.114*blue
    detail=lum-np.asarray(local_mean.crop(box))
    water=(blue-red>25)&(green-red>15)&(blue-green>8)
    ocean=np.clip(18+(lum-142)*0.21,12,31)
    land=np.clip(46+(lum-174)*0.40+detail*1.75+np.maximum(0,lum-204)*1.5,26,153)
    night=np.power(np.clip((np.asarray(lights.crop(box)).astype(np.float32)-8)/245,0,1),1.4)
    color=np.stack([np.where(water,ocean-4,land*0.98)+151*night,
                    np.where(water,ocean+3,land*1.00)+128*night,
                    np.where(water,ocean+7,land*1.00)+89*night],axis=-1)
    atlas.paste(Image.fromarray(np.uint8(np.clip(color,0,255))),box[:2])
draw=ImageDraw.Draw(atlas,'RGBA')
def draw_features(name,color):
    for feature in json.loads((cache/name).read_text(encoding='utf-8'))['features']:
        geo=feature['geometry']
        lines=[geo['coordinates']] if geo['type']=='LineString' else geo['coordinates']
        for line in lines:
            run=[]
            for lon,lat,*_ in line:
                p=((lon+180)*width/360,(90-lat)*height/180)
                if run and abs(p[0]-run[-1][0])>width/2:
                    if len(run)>1: draw.line(run,fill=color,width=1)
                    run=[]
                run.append(p)
            if len(run)>1: draw.line(run,fill=color,width=1)
draw_features('borders.geojson',(205,203,193,80))
draw_features('coasts.geojson',(200,206,203,86))
for level in range(4):
    columns,rows=2**(level+1),2**level
    levelimage=atlas if level==3 else atlas.resize((columns*512,rows*512),Image.Resampling.LANCZOS)
    for x in range(columns):
        folder=out/str(level)/str(x)
        folder.mkdir(parents=True,exist_ok=True)
        for y in range(rows):
            tile=levelimage.crop((x*512,y*512,(x+1)*512,(y+1)*512))
            tile.save(folder/(str(y)+'.jpg'),quality=90,subsampling=0,optimize=True)
print('Wrote 170 local geographic tiles (levels 0–3).')
`;
const proc=spawnSync(process.env.KORVNT_CARTOGRAPHY_PYTHON||'python',['-c',python,cache,out],{stdio:'inherit'});
if(proc.error)throw proc.error;
process.exitCode=proc.status??1;
