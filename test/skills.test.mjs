import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {skillContext,skillsConfig} from '../src/skills.mjs';
test('disabled is backward compatible',async()=>assert.deepEqual(await skillContext('/missing',undefined,'developer',{}),{prompt:'',skills:[]}));
test('bounded selection and provenance',async()=>{const root=await mkdtemp(join(tmpdir(),'autodev-skills-'));try{const dir=join(root,'tools/agent-skills');await mkdir(join(dir,'registry'),{recursive:true});await mkdir(join(dir,'skills/frontend-design'),{recursive:true});await writeFile(join(dir,'registry/skills.json'),JSON.stringify({version:1,skills:[{id:'frontend-design',path:'skills/frontend-design/SKILL.md',keywords:['responsive']}]}));await writeFile(join(dir,'skills/frontend-design/SKILL.md'),'layout guidance');const r=await skillContext(root,{enabled:true},'developer',{task:{title:'responsive UI'}});assert.equal(r.skills[0].id,'frontend-design');assert.equal(r.skills[0].sha256.length,64);assert.match(r.prompt,/layout guidance/);assert.equal((await skillContext(root,{enabled:true,maxBytes:1},'developer',{goal:'responsive'})).skills.length,0);assert.equal((await skillContext(root,{enabled:true},'developer',{goal:'unrelated'})).skills.length,0);}finally{await rm(root,{recursive:true,force:true});}});
test('invalid budgets',()=>assert.throws(()=>skillsConfig({enabled:true,maxSkills:99})));

test('auto discovery prefers native names, limits references and never duplicates guidance across roles',async t=>{
  const root=await mkdtemp(join(tmpdir(),'autodev-native-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const params={goal:{title:'Adjust CSS padding'}};
  assert.deepEqual((await skillContext(root,{enabled:true},'developer',params)).skills,[]);
  const dir='tools/agent-skills/';
  const path='skills/frontend-design/SKILL.md';
  const native='.agents/skills/frontend-design/SKILL.md';
  const content={
    [dir+'registry/skills.json']:JSON.stringify({version:1,skills:[{id:'frontend-design',keywords:['css'],path}]}),
    [dir+path]:'Guidance references/padding.md references/security.md',
    [dir+'skills/frontend-design/references/padding.md']:'Spacing guidance',
    [dir+'skills/frontend-design/references/security.md']:'Private unrelated text',
    [native]:'Native body already available'
  };
  for (const [file,body] of Object.entries(content)) {
    await mkdir(join(root,file,'..'),{recursive:true});
    await writeFile(join(root,file),body);
  }
  const files=Object.keys(content);
  const local=await skillContext(root,undefined,'developer',params,files);
  assert.equal(local.skills[0].source,'native');
  assert.match(local.prompt,/\$frontend-design/);
  assert.doesNotMatch(local.prompt,/Native body|Spacing guidance/);
  const fallback=await skillContext(root,undefined,'developer',params,files.filter(f=>f!==native));
  assert.match(fallback.prompt,/Spacing guidance/);
  assert.doesNotMatch(fallback.prompt,/Private unrelated text/);
  assert.equal((await skillContext(root,false,'developer',params,files)).prompt,'');
  for(const role of ['planner','reviewer']) assert.equal((await skillContext(root,undefined,role,params,files)).prompt,'');
});
