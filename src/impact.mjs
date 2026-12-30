import { normalizeRequirements } from './contracts.mjs';
import { readFile, lstat, realpath } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { git } from './process.mjs';

// Only literal runner entry points from the committed owner configuration
// can be narrowed. Never append selectors to a shell expression or wrapper.
const runners = new Map([
  ['node --test','node'], ['vitest run','vitest'], ['jest','jest'],
  ['pytest','pytest'], ['python -m pytest','pytest'], ['python3 -m pytest','pytest'],
  ['go test ./...','go'], ['cargo test','cargo']
]);
const js = /\.[cm]?[jt]sx?$/;
const style = /\.(?:css|scss|sass|less)$/i;
const testFile = /(?:\.(?:test|spec)\.[cm]?[jt]sx?|(?:^|\/)test_[^/]+\.py|_test\.(?:go|py)|^tests\/[\w-]+\.rs)$/;
const expensive = /(?:^|[/. _-])(?:e2e|playwright|cypress|browser|integration|simulations?|balance|benchmarks?|performance|stress)(?:[/. _-]|$)/i;
const literal = path => path.split('/').every(part => /^[\w][\w.-]*$/.test(part));

export function approvedRunners(config, scripts = {}) {
  const result = new Map();
  for (const argv of config.checks.final) {
    const [exe,...args] = argv;
    const direct = [exe === process.execPath ? 'node' : exe,...args];
    if (runners.has(direct.join(' ')) && direct.every(word => !/\s/.test(word))) {
      result.set(runners.get(direct.join(' ')), argv);
    }
    if ((exe==='bun' && args[0]!=='run') || !['npm','pnpm','yarn','bun'].includes(exe) || !['test','run test'].includes(args.join(' ')) ||
        args.some(word => /\s/.test(word)) || scripts.pretest || scripts.posttest) continue;
    const runner = runners.get(scripts.test);
    if (['node','vitest','jest'].includes(runner)) {
      result.set(runner,exe === 'npm' ? [...argv,'--'] : argv);
    }
  }
  return result;
}

export function changeKinds(paths) {
  return [...new Set(paths.map(path => {
    if (style.test(path)) return 'styles';
    if (/^(?:\.github\/|infra\/)|(?:Dockerfile|\.tf$|compose\.ya?ml)/i.test(path)) return 'infrastructure';
    if (/(?:^|[/.])(?:config|settings\.json)|\.config\.|\.toml$/i.test(path)) return 'configuration';
    if (/(?:^|\/)(?:api|routes?|controllers?|endpoints?)[/.]/i.test(path)) return 'api';
    if (/(?:^|\/)(?:storage|db|database|migrations?|repositories|schema)[/.]|\.sql$/i.test(path)) return 'storage';
    if (/\.(?:vue|svelte|jsx|tsx|html)$|(?:^|\/)(?:ui|components?|pages?)\//i.test(path)) return 'ui';
    if (/\.md$/i.test(path)) return 'docs';
    return 'logic';
  }))];
}

function dependencies(file, text, known) {
  const links = new Set();
  const add = name => {
    const key = name.replace(/\.[cm]?[jt]sx?$/,'');
    for (const candidate of known.get(key) || []) links.add(candidate);
    for (const candidate of known.get(key+'/index') || []) links.add(candidate);
  };
  if (file.endsWith('.py')) {
    for (const [,name] of text.matchAll(/^\s*(?:from|import)\s+([\w.]+)/gm)) {
      const module = name.replaceAll('.','/')+'.py';
      add(module);
      add('src/'+module);
      add(posix.join(posix.dirname(file),module));
    }
  } else {
    for (const [,name] of text.matchAll(/(?:\bfrom\s*|\b(?:require|import)\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      if (name.startsWith('.')) add(posix.join(posix.dirname(file),name));
      if (name.startsWith('@/') || name.startsWith('~/')) add('src/'+name.slice(2));
    }
  }
  return links;
}

export async function discoverImpact(cwd, base, config, rulesRoot=cwd) {
  const entries = (await git(cwd,'ls-tree','-r','-z',base)).split('\0');
  const files = entries.filter(row=>row.startsWith('100')).map(row=>row.slice(row.indexOf('\t')+1));
  const readBase = path => files.includes(path) ? git(cwd,'show',base+':'+path) : '';
  // Project instructions can be locally ignored by Git yet present in agent context.
  const ownerRoot=await realpath(rulesRoot);
  const rules = (await Promise.all(['AGENTS.md','.autodev/rules.md'].map(async path=>
    files.includes(path) ? readBase(path) : source(ownerRoot,path)))).join('\n');
  const docs = (await Promise.all(['README.md','CONTRIBUTING.md','docs/testing.md','TESTING.md'].map(readBase))).join('\n');
  const manifest = await readBase('package.json');
  const scripts = manifest ? JSON.parse(manifest).scripts || {} : {};
  const approved = approvedRunners(config,scripts);
  // A package runner cannot safely choose between multiple JS test frameworks.
  const jsTools = ['node','jest','vitest'].filter(name=>approved.has(name));
  if (jsTools.length>1) for (const name of jsTools) approved.delete(name);
  const tests = files.filter(path=>literal(path) && testFile.test(path) && !expensive.test(path));
  const tools = files.filter(path=>/(?:^|\/)(?:package\.json|pyproject\.toml|go\.mod|Cargo\.toml|pytest\.ini|(?:vitest|jest|playwright|vite)\.config\.\w+)$/.test(path));
  const hints = [...new Set((rules+'\n'+docs).match(/\b(?:vitest|pytest|jest|playwright|go test|cargo test|node --test)\b/gi) || [])];
  const skillFiles=files.filter(path=>path.startsWith('.agents/skills/')||path.startsWith('tools/agent-skills/'));
  if (entries.some(row=>row.startsWith('160000 ') && row.endsWith('\ttools/agent-skills'))) skillFiles.push('tools/agent-skills');
  return { rules, scripts, approved, tests, tools, hints, files, base, skillFiles };
}

async function source(cwd, file) {
  const path = join(cwd,file);
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > 512_000 || await realpath(path) !== path) return '';
    return await readFile(path,'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

// Traverse imports backwards from the diff. Only committed test entry points
// are eligible, even if a candidate adds a matching test or package script.
export async function affectedTests(cwd, catalog, paths) {
  if (!paths.length || paths.every(path=>style.test(path))) return [];
  const sources = [...new Set([...catalog.files,...paths])].filter(file=>js.test(file) || /\.(?:vue|svelte|py)$/.test(file));
  const known = new Map();
  for (const file of [...sources,...paths]) {
    const key = file.replace(/\.[cm]?[jt]sx?$/,'');
    if (!known.has(key)) known.set(key,[]);
    known.get(key).push(file);
  }
  const reverse = new Map();
  for (let i=0; i<sources.length; i+=24) {
    await Promise.all(sources.slice(i,i+24).map(async file=>{
      for (const dep of dependencies(file,await source(cwd,file),known)) {
        if (!reverse.has(dep)) reverse.set(dep,[]);
        reverse.get(dep).push(file);
      }
    }));
  }
  const reached = new Set(paths);
  for (const path of reached) for (const consumer of reverse.get(path) || []) reached.add(consumer);
  const family = path => /\.(py|rs)$/.test(path) ? posix.extname(path) : 'js';
  const stems = new Set([...reached].map(path=>family(path)+':'+posix.basename(path,posix.extname(path))));
  return catalog.tests.filter(test=>{
    if (reached.has(test)) return true;
    if (test.endsWith('.go')) return paths.some(p=>p.endsWith('.go') && posix.dirname(p)===posix.dirname(test));
    const stem = posix.basename(test,posix.extname(test)).replace(/^test_/,'').replace(/(?:_test|\.test|\.spec)$/,'');
    return stems.has(family(test)+':'+stem) && !['index','main','app'].includes(stem);
  });
}

export function focusedGates(catalog, tests) {
  const gates = [];
  for (const [runner,argv] of catalog.approved) {
    const eligible = tests.filter(path=>{
      if (runner === 'pytest') return path.endsWith('.py');
      if (runner === 'cargo') return path.endsWith('.rs');
      if (runner === 'go') return path.endsWith('.go');
      return runner === 'node' ? /\.[cm]?js$/.test(path) : js.test(path);
    });
    const commands = new Map();
    for (const path of eligible) {
      let args = [path];
      if (runner === 'go') args = [posix.dirname(path)==='.' ? '.' : './'+posix.dirname(path)];
      if (runner === 'cargo') args = ['--test',posix.basename(path,'.rs')];
      if (runner === 'jest') args = ['--runTestsByPath',path];
      const prefix = runner === 'go' ? argv.slice(0,-1) : argv;
      const command = [...prefix,...args];
      const id = 'impact-'+runner+'-'+createHash('sha256').update(JSON.stringify(command)).digest('hex').slice(0,12);
      commands.set(id,{id,argv:command,scope:'unit',profile:'targeted',cache:true,dynamic:true});
    }
    gates.push(...commands.values());
  }
  return gates;
}

export function limitsFor(goal, rules) {
  const text = [rules,normalizeRequirements(goal).source].join('\n');
  const deny = text.match(/(?:\b(?:no|never|avoid|skip|without|do not|don't)\b|не запуска[йт]|без)[^.;\n]*/gi) || [];
  return {
    browser: deny.some(s=>/browser|playwright|cypress|браузер/i.test(s) && !/full playwright/i.test(s)),
    tools: ['vitest','jest','pytest'].filter(tool=>deny.some(s=>
      new RegExp('\\b'+tool+'\\b','i').test(s.replace(/\bfull\s+(?:vitest|jest|pytest)\b/gi,'')))),
    tests: deny.some(s=>/(?:no|without|skip|never run|do not run|don't run) (?:any |unit |functional )?tests\b|без тестов|не запускай тесты/i.test(s)),
    build: deny.some(s=>/build|сборк/i.test(s)),
    simulation: deny.some(s=>/simulat|симуляц/i.test(s))
  };
}

export function forbidden(gate, decision, limits, scripts) {
  const argv = gate.argv || [];
  const script = ['npm','pnpm','yarn','bun'].includes(argv[0]) ? scripts[argv[1]==='run'?argv[2]:argv[1]] : '';
  const command = argv.join(' ');
  const text = command+' '+(script || '');
  const browser = gate.scope==='browser' || /\b(?:playwright|cypress)\b/i.test(text);
  const build = /\bbuild\b/i.test(text);
  const simulation = /\b(?:simulations?|simulate|benchmark)\b/i.test(text);
  if (limits.tools?.some(tool=>new RegExp('\\b'+tool+'\\b','i').test(text))) return true;
  if ((limits.browser && browser) || (limits.build && build) || (limits.simulation && simulation) ||
      (limits.tests && (browser || gate.scope==='unit' || gate.scope==='integration' || /\b(?:tests?|vitest|jest|pytest)\b/i.test(text)))) return true;
  if (decision.fullAuthorized) return false;
  const fixed = gate.dynamic || argv.some(arg=>literal(arg) && testFile.test(arg)) || /(?:^|\s)--(?:changed|related|onlyChanged)(?:\s|$)/.test(script || '');
  return build || simulation || (!fixed && (/\b(?:vitest|jest|pytest|playwright|cypress)\b|--test\b|\b(?:go|cargo|mvn|gradle|dotnet) test\b/i.test(text) ||
    /^(?:npm|pnpm|yarn|bun) (?:run )?test(?: |$)/.test(command)));
}

export async function applyImpact(cwd, catalog, paths, decision, selection, limits, tree) {
  cwd = await realpath(cwd);
  const kinds = changeKinds(paths);
  // Only ignore edits fully contained in existing single-file style blocks.
  const functional = [];
  for (const path of paths) {
    if (style.test(path) || /\.md$/i.test(path)) continue;
    if (/\.(vue|svelte)$/.test(path) && catalog.files.includes(path)) {
      const strip = text=>text.replace(/(<style(?:\s[^>]*)?>)[\s\S]*?<\/style>/gi,'$1</style>');
      const before = await git(cwd,'show',catalog.base+':'+path);
      const after = await source(cwd,path);
      if (after && before!==after.trimEnd() && strip(before)===strip(after.trimEnd())) continue;
    }
    functional.push(path);
  }
  const visual = paths.length>0 && !functional.length;
  decision.reasons.push('Change impact: '+kinds.join(', '));
  const key = tree && JSON.stringify([tree,functional]);
  let tests = key && catalog.lastImpact?.key === key ? catalog.lastImpact.tests : undefined;
  if (!tests) {
    tests = !functional.length || !catalog.tests.length ? [] : await affectedTests(cwd,catalog,functional);
    if (key) catalog.lastImpact = {key,tests};
  }
  const tracked = tests.length ? new Set((await git(cwd,'ls-files','-z')).split('\0')) : new Set();
  const valid = [];
  for (const test of tests) {
    if (tracked.has(test) && await source(cwd,test)) valid.push(test);
  }
  const retained = [];
  for (const gate of selection.gates) {
    const restricted = forbidden(gate,decision,limits,catalog.scripts);
    const fixed = (gate.argv || []).filter(arg=>catalog.tests.includes(arg));
    const irrelevant = !decision.fullAuthorized && (
      (visual && (['unit','integration'].includes(gate.scope) || fixed.length)) ||
      (gate.scope==='unit' && !gate.paths && fixed.length && !fixed.some(arg=>valid.includes(arg))) ||
      (gate.scope==='browser' && !limits.browserNeeded && !gate.paths && !kinds.includes('ui'))
    );
    if (!restricted && !irrelevant) {
      retained.push(gate);
      continue;
    }
    selection.skipped.push(gate.id);
    selection.skippedReasons[gate.id] = restricted ? 'Not authorized by verification policy.' : 'Outside change impact.';
    if ((!irrelevant && restricted) || decision.policy==='legacy-mandatory') {
      decision.missingGate = gate.id;
      decision.blocked = true;
      decision.blockReason ||= 'Mandatory gate unavailable under current policy: '+gate.id;
      decision.reasons.push(decision.blockReason);
    }
  }
  if (!decision.fullAuthorized && !visual) {
    for (const gate of focusedGates(catalog,valid)) {
      if (forbidden(gate,decision,limits,catalog.scripts)) continue;
      if (!retained.some(g=>g.scope==='unit' && g.argv?.includes(gate.argv.at(-1)))) retained.push(gate);
    }
  }
  selection.gates = retained;
  if (!visual && !retained.some(g=>g.scope==='unit')) {
    decision.noUnitGate = true;
    decision.reasons.push('No focused unit test selected. Check receipts for other evidence.');
  }
  return selection;
}
