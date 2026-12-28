import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';

/** Detect suggestions only; never execute project commands during init. */
export async function detectProject(root) {
  const has = path => existsSync(join(root, path));
  if (has('package.json')) {
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    const locks = [['npm','package-lock.json'],['npm','npm-shrinkwrap.json'],['pnpm','pnpm-lock.yaml'],['yarn','yarn.lock'],['bun','bun.lock'],['bun','bun.lockb']].filter(([,p])=>has(p));
    const managers = [...new Set(locks.map(([m])=>m))];
    const declared = typeof pkg.packageManager === 'string' ? pkg.packageManager.split('@')[0] : null;
    const valid = ['npm','pnpm','yarn','bun'];
    if (managers.length > 1 || (declared && (!valid.includes(declared) || (managers.length && managers[0] !== declared)))) {
      return { stack:'node', setup:[], checks:{task:[],final:[]}, note:'Ambiguous package-manager configuration; choose commands manually.' };
    }
    const manager = declared || managers[0] || 'npm';
    let setup = [];
    if (managers.includes('npm')) setup = [['npm','ci']];
    if (managers.includes('pnpm')) setup = [['pnpm','install','--frozen-lockfile']];
    if (managers.includes('bun')) setup = [['bun','install','--frozen-lockfile']];
    // Yarn Classic and Berry have different install flags; ask owner to configure setup.
    const scripts = pkg.scripts || {};
    const exists = name => typeof scripts[name] === 'string' && scripts[name].trim() && !/Error: no test specified/i.test(scripts[name]);
    const type = ['typecheck','type-check','check:types'].find(exists);
    const task = [type, exists('lint') ? 'lint' : null].filter(Boolean).map(s=>[manager,'run',s]);
    const final = ['test','build'].filter(exists).map(s=>[manager,'run',s]);
    const gates = [];
    for (const [script,profile,scope] of [
      ['test:changed','targeted','unit'],['test:targeted','targeted','unit'],['test:component','targeted','unit'],
      ['lint:changed','targeted','command'],['typecheck:changed','targeted','command'],
      ['test:unit','standard','unit'],['test:affected','standard','unit'],['test:integration','standard','integration'],
      ['lint:affected','standard','command'],['typecheck:affected','standard','command']
    ]) if (exists(script)) gates.push({ id:'script-'+script.replace(/[^a-zA-Z0-9_-]/g,'-'), argv:[manager,'run',script], scope, stage:'both', profile });
    return { stack:'node', setup, checks:{task,final}, ...(gates.length ? {quality:{gates}} : {}), note:'Review detected scripts and dependency setup; only explicitly named changed, affected, unit, or integration scripts receive a non-full profile. Test scripts must terminate in headless mode.' };
  }
  if (has('Cargo.toml')) return { stack:'rust', setup:[], checks:{task:[['cargo','check']],final:[['cargo','test']]}, note:'Review workspace, features and required toolchain.' };
  if (has('go.mod')) return { stack:'go', setup:[], checks:{task:[['go','vet','./...']],final:[['go','test','./...']]}, note:'Review build tags and integration-test requirements.' };
  return { stack:'generic', setup:[], checks:{task:[],final:[]}, note:'Configure explicit project commands (including Python or other toolchains) before running.' };
}
