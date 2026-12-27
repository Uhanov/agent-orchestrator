import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execute, passed } from '../src/process.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
async function walk(dir) {
  const files=[];
  for(const entry of await readdir(dir,{withFileTypes:true})) {
    const path=join(dir,entry.name);
    if(entry.isDirectory()) files.push(...await walk(path));
    else if(entry.name.endsWith('.mjs')) files.push(path);
  }
  return files;
}
for (const dir of ['src','test','scripts']) {
  for (const file of await walk(join(root,dir))) {
    const result=await execute([process.execPath,'--check',file],{cwd:root});
    if(!passed(result)) {
      console.error(result.stderr || `Syntax check failed: ${file}`);
      process.exitCode=1;
    }
  }
}
