import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { git } from '../src/process.mjs';
import { detectProject } from '../src/detect.mjs';
import { discoverImpact, changeKinds, approvedRunners, applyImpact, limitsFor, forbidden, focusedGates } from '../src/impact.mjs';
import { selectVerificationProfile } from '../src/verification.mjs';
import { browserTaskRequired } from '../src/browser.mjs';

async function fixture(t,files) {
  const root=await mkdtemp(join(tmpdir(),'impact-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await git(root,'init');
  for(const [path,content] of Object.entries(files)) {
    await mkdir(join(root,path,'..'),{recursive:true});
    await writeFile(join(root,path),content);
  }
  await git(root,'add','.');
  await git(root,'-c','user.name=Test','-c','user.email=test@example.invalid','commit','-m','fixture');
  return root;
}

test('Goal Breaker shape narrows pnpm Vitest by UI and transitive logic imports, without a targeted gate',async t=>{
  const root=await fixture(t,{
    'package.json':JSON.stringify({scripts:{test:'vitest run'}}),
    'AGENTS.md':'Run the full regression suite only when the user directly requests it.',
    'README.md':'Use vitest', 'vitest.config.ts':'export default {}',
    'src/ui/Badge.vue':'<script>import {price} from "../price"</script><style>b{color:red}</style>',
    'src/price.ts':'export {price} from "./tax"',
    'src/tax.ts':'export const price=1',
    'src/view.test.ts':'import Badge from "@/ui/Badge.vue"',
    'src/other.test.ts':'throw Error()',
    'src/balance.simulation.test.ts':'import "./tax"'
  });
  const config={verification:{mode:'targeted'},checks:{final:[['pnpm','run','test']]}};
  const catalog=await discoverImpact(root,'HEAD',config);
  assert.deepEqual(catalog.hints,['vitest']);
  assert.ok(catalog.tools.includes('vitest.config.ts'));
  async function plan(paths,title='Fix price') {
    const goal={title};
    const decision=selectVerificationProfile(config,{goal,paths,rules:catalog.rules});
    const result=await applyImpact(root,catalog,paths,decision,{gates:[],skipped:[],skippedReasons:{}},limitsFor(goal,catalog.rules));
    return result.gates.map(g=>g.argv);
  }
  const expected=[['pnpm','run','test','src/view.test.ts']];
  assert.deepEqual(await plan(['src/ui/Badge.vue']),expected);
  assert.deepEqual(await plan(['src/tax.ts']),expected);
  assert.deepEqual(await plan(['src/tax.ts','src/price.ts']),expected);
  assert.deepEqual(await plan(['src/style.css']),[]);
  await writeFile(join(root,'src/ui/Badge.vue'),'<script>import {price} from "../price"</script><style>b{color:blue}</style>');
  assert.deepEqual(await plan(['src/ui/Badge.vue']),[]);
  assert.equal(browserTaskRequired({title:'Fix CSS in UI component'}),false);
  assert.deepEqual(await plan(['src/unknown.ts']),[]);
  assert.deepEqual(await plan(['src/tax.ts'],'Fix tax without tests'),[]);
  assert.deepEqual(await plan(['src/tax.ts'],'Fix tax. Do not run Vitest.'),[]);
  await unlink(join(root,'src/view.test.ts'));
  await symlink('other.test.ts',join(root,'src/view.test.ts'));
  assert.deepEqual(await plan(['src/tax.ts']),[]);
});

test('pytest discovery, exact Go package and Rust integration target',async t=>{
  const root=await fixture(t,{'pytest.ini':'[pytest]','src/math.py':'x=1','tests/test_sum.py':'from math import x'});
  const config=await detectProject(root);
  assert.equal(config.stack,'python');
  const catalog=await discoverImpact(root,'HEAD',config);
  const plan=await applyImpact(root,catalog,['src/math.py'],{reasons:[]},{gates:[]},{});
  assert.deepEqual(plan.gates[0].argv,['python3','-m','pytest','tests/test_sum.py']);
  const approved=approvedRunners({checks:{final:[['go','test','./...'],['cargo','test']]}});
  assert.deepEqual(focusedGates({approved},['pkg/math_test.go','tests/math.rs']).map(g=>g.argv),
    [['go','test','./pkg'],['cargo','test','--test','math']]);
  assert.deepEqual(changeKinds(['x.css','a.tsx','tax.js','routes/x.ts','db/x.ts','a.config.js','Dockerfile']),
    ['styles','ui','logic','api','storage','configuration','infrastructure']);
});

test('policy denies broad or untrusted commands even when labeled targeted',()=>{
  const config={verification:{mode:'adaptive'},checks:{final:[['npm','test'],['sh','-c','pytest']]}};
  for (const scripts of [{test:'vitest run && echo injected'},{test:'vitest run',pretest:'echo injected'},{}])
    assert.equal(approvedRunners(config,scripts).size,0);
  const decision=selectVerificationProfile(config,{goal:{title:'Fix logic'},rules:'targeted-only'});
  for(const argv of [['node','--test'],['npm','test'],['pnpm','run','build'],['playwright','test'],['cargo','test']])
    assert.equal(forbidden({argv},decision,{},{}),true);
  const full=selectVerificationProfile(config,{goal:{title:'Run the full test suite'},rules:'Never run the full suite'});
  assert.equal(full.conflict,true);
  assert.equal(full.fullAuthorized,false);
});
