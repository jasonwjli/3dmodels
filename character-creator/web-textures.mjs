import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const exec = promisify(execFile);
const at = name => new URL(name, import.meta.url);
const cache = at('./.texture-cache/');

export async function encodeWebTextures(assets) {
  await fs.mkdir(cache,{recursive:true});
  const jobs = new Map();
  const assignments = [];
  async function queue(bytes,quality) {
    const key=createHash('sha256').update(`webp-v2/${quality}/`).update(bytes).digest('hex');
    const output=fileURLToPath(new URL(key+'.webp',cache));
    if(!jobs.has(key)){
      const source=fileURLToPath(new URL(key+'.png',cache));
      if(!await fs.stat(output).catch(()=>null)){
        await fs.writeFile(source,bytes);
        jobs.set(key,{source,output,quality});
      }
    }
    return output;
  }

  for(const [,asset] of assets){
    const {json,bytes}=asset;
    const color=new Set(), data=new Set();
    function visit(value){
      for(const [key,child] of Object.entries(value)){
        if(!child||typeof child!=='object')continue;
        if(key.endsWith('Texture')&&Number.isInteger(child.index)){
          const image=json.textures[child.index]?.source;
          (key==='baseColorTexture'||key==='emissiveTexture'?color:data).add(image);
        }else visit(child);
      }
    }
    for(const material of json.materials??[])visit(material);
    for(const index of color){
      const image=json.images[index];
      if(!image||image.mimeType!=='image/png'||data.has(index))continue;
      const view=json.bufferViews[image.bufferView];
      if(view.byteLength<128_000)continue;
      const start=view.byteOffset??0;
      const output=await queue(bytes.subarray(start,start+view.byteLength),/face|head|skin|hairline/i.test(image.name??'')?95:90);
      assignments.push({asset,index,output,size:view.byteLength});
    }
  }
  if(jobs.size){
    const manifest=fileURLToPath(new URL('jobs.json',cache));
    await fs.writeFile(manifest,JSON.stringify([...jobs.values()]));
    const local='C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
    const blender=process.env.BLENDER_PATH??(process.platform==='win32'&&await fs.stat(local).catch(()=>null)?local:'blender');
    try{
      await exec(blender,['-b','--factory-startup','--python-exit-code','1','--python',
        fileURLToPath(at('./encode-web-textures.py')),'--',manifest],{maxBuffer:2**20});
    }catch(error){
      console.warn('WebP encoding unavailable. Unencoded textures will be kept.',error.stderr||error.message);
    }finally{
      await Promise.all([...jobs.values()].map(job=>fs.rm(job.source,{force:true})));
      await fs.rm(manifest,{force:true});
    }
  }
  for(const {asset,index,output,size} of assignments){
    const bytes=await fs.readFile(output).catch(()=>null);
    if(bytes&&bytes.length<size&&bytes.toString('ascii',8,12)==='WEBP'){
      (asset.imageOverrides??=new Map()).set(index,bytes);
    }
  }
}
