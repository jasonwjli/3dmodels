import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {generatedPublic} from './asset-paths.mjs';
import {valleyApi} from './valley-api.mjs';

export default defineConfig(({mode})=>({
  base:'./',
  publicDir:fileURLToPath(generatedPublic),
  build:{rollupOptions:{input:{
    creator:fileURLToPath(new URL('./index.html',import.meta.url)),
    valley:fileURLToPath(new URL('./valley.html',import.meta.url)),
  }}},
  plugins:[valleyApi(loadEnv(mode,fileURLToPath(new URL('.',import.meta.url)),'')),{
    name:'version-preview-assets',
    apply:'build',
    async writeBundle({dir}){
      const manifest=JSON.parse(await fs.readFile(new URL('./src/model-versions.generated.json',import.meta.url)));
      await Promise.all(Object.entries(manifest).map(([name,version])=>{
        const extension=path.extname(name);
        const destination=name.slice(0,-extension.length)+'.'+version+extension;
        return fs.rename(path.join(dir,'models',name),path.join(dir,'models',destination));
      }));
    },
  }],
}));
