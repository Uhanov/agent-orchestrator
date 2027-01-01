import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepare,attempt,baseline,managed,price,admission} from '../scripts/benchmark/run.mjs';
import {publish,summarize} from '../scripts/benchmark/report.mjs';
import {execute} from '../src/process.mjs';
process.env.GIT_CONFIG_GLOBAL=process.platform==='win32'?'NUL':'/dev/null';
process.env.GIT_CONFIG_NOSYSTEM='1';
delete process.env.AUTODEV_WORKTREE_ROOT;
test('dry-run and mismatched approval never dispatch',async()=>{
  for(const args of [[],['--confirm','wrong']]) {
    const r=await execute([process.execPath,'scripts/benchmark/run.mjs',...args],{cwd:process.cwd(),env:{...process.env,PATH:''}});
    assert.equal(r.code,args.length?1:0);
    if(!args.length) assert.equal(JSON.parse(r.stdout).dryRun,true);
    else assert.match(r.stderr,/matching dry-run/);
  }
  const {plan}=await prepare({suite:'full'});
  assert.equal(plan.count,54);
  assert.equal(new Set(plan.schedule.filter(x=>x.id==='price').map((x,i,a)=>i%3?null:a.slice(i,i+3).map(y=>y.mode).join()).filter(Boolean)).size,6);
  assert.equal(admission(plan,[{total:null}]),'unknown usage');
  assert.ok(admission({...plan,budget:plan.tokens},[{total:1}]));
});
test('failed attempts stay charged and unknown costs propagate',()=>{
  const cost=price({uncached:25,cached:75,output:10},[2,1,5]);
  assert.equal(cost,175/1e6);
  const rows=[false,true].map(success=>({mode:'Baseline',success,cost,total:110}));
  assert.equal(summarize(rows)[0].costPerSuccess,2*cost);
  rows[0].cost=null;
  assert.equal(summarize(rows)[0].costPerSuccess,null);
  assert.equal(summarize(rows)[0].tokensPerSuccess,220);
});
test('isolated real engine and ordinary CLI with local fixture provider produce independent receipts',async t=>{
  const data=await prepare({model:'fixture'});
  const provider=[process.execPath,fileURLToPath(new URL('fixtures/benchmark-agent.mjs',import.meta.url))];
  const rows=[];
  const tree=await attempt(data,data.plan.schedule[0],null,null,provider);
  for(const item of data.plan.schedule) {
    const row=await attempt(data,item,(cwd,mode,task,command)=>mode==='Baseline'?baseline(cwd,data.plan,command,task):managed(cwd,mode,task),tree,provider);
    assert.ok(row.success,JSON.stringify(row));
    assert.equal(row.total,110*row.calls);
    assert.equal(row.uncached,25*row.calls);
    rows.push(row);
  }
  assert.deepEqual(rows[1].supplied,[]);
  assert.deepEqual(rows[2].supplied,['domain']);
  const dir=await mkdtemp(join(tmpdir(),'bench-output-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await publish(dir,{plan:data.plan,rows,stop:null});
  for(const ext of ['json','md','html']) assert.match(await readFile(join(dir,'report.'+ext),'utf8'),/Baseline/);
});
test('all starting snapshots fail acceptance and valid changes pass independently',async()=>{
  const data=await prepare({suite:'full'});
  for(const c of data.cases.slice(1)) {
    const tree=await attempt(data,c);
    const row=await attempt(data,c,async cwd=>{
      if(c.id==='cart') await writeFile(join(cwd,'cart.mjs'),'export const subtotal=a=>a.reduce((s,l)=>s+l.price*l.quantity,0)');
      else {
        await writeFile(join(cwd,'stock.mjs'),`export function reserve(s,lines){
          const copy={...s};
          for(const {sku,quantity:q} of lines) if(!Object.hasOwn(copy,sku)||!Number.isInteger(q)||q<=0||(copy[sku]-=q)<0)return false;
          Object.assign(s,copy);return true;
        }`);
        await writeFile(join(cwd,'checkout.mjs'),"import {reserve} from './stock.mjs';export const checkout=(s,o,x)=>o.has(x.id)||reserve(s,x.lines)&&!!o.add(x.id)");
      }
      return {cwd,status:'ready',total:10};
    },tree);
    assert.ok(row.success,JSON.stringify(row));
  }
});
test('custom snapshot, rejected solution, spending admission and reproducible approval',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bench-custom-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const manifest=join(dir,'suite.json');
  await writeFile(manifest,JSON.stringify({project:'.',files:['x.mjs','public.mjs'],check:['node','public.mjs'],
    accept:'private.mjs',skill:'Check sign',cases:[{id:'sign',task:'Return the sign in x.mjs',edit:['x.mjs']}]}));
  await writeFile(join(dir,'x.mjs'),'export const sign=x=>0');
  await writeFile(join(dir,'public.mjs'),"import {sign} from './x.mjs'; if(process.argv[2]&&sign(2)!==1)process.exit(1)");
  await writeFile(join(dir,'private.mjs'),"const {sign}=await import('file://'+process.cwd()+'/x.mjs'); if(sign(-1)!==-1)process.exit(1)");
  const options={manifest,rates:'1,1,1',spend:'0.08'};
  const data=await prepare(options);
  assert.equal((await prepare(options)).plan.id,data.plan.id);
  const item=data.plan.schedule[0],tree=await attempt(data,item);
  const row=await attempt(data,item,async cwd=>{
    await writeFile(join(cwd,'x.mjs'),'export const sign=x=>1');
    return {cwd,status:'ready',total:30000,cached:0,uncached:29000,output:1000};
  },tree);
  assert.equal(row.check,true);
  assert.equal(row.acceptance,false);
  assert.equal(row.success,false);
  assert.equal(admission(data.plan,[row]),'insufficient remaining spend');
  assert.equal(admission(data.plan,[{...row,cost:null}]),'unknown cost');
  assert.equal(await readFile(join(dir,'x.mjs'),'utf8'),'export const sign=x=>0');
  await writeFile(join(dir,'x.mjs'),'export const sign=x=>2');
  assert.notEqual((await prepare(options)).plan.id,data.plan.id);
});
