import { defineConfig } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {generatedPublic} from './asset-paths.mjs';

export default defineConfig({
  base:'./',
  publicDir:fileURLToPath(generatedPublic),
  plugins:[{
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
});
