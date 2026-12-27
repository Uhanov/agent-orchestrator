import { git } from './process.mjs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const stable = /^(?:v)?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const order = ['none','patch','minor','major'];
export function parseVersion(s) {
  const m = stable.exec(s);
  if (!m) throw new Error('Expected stable semantic version X.Y.Z');
  const numbers = m.slice(1).map(Number);
  if (!numbers.every(Number.isSafeInteger)) throw new Error('Version number too large');
  return numbers;
}
export function nextVersion(current, bump) {
  const [major,minor,patch] = parseVersion(current);
  if (bump === 'major') return [major+1,0,0].join('.');
  if (bump === 'minor') return [major,minor+1,0].join('.');
  if (bump === 'patch') return [major,minor,patch+1].join('.');
  return current.replace(/^v/,'');
}
export function classify(entries) {
  let bump = 'none';
  const commits = entries.map(({sha,subject,body=''})=>{
    const conventional = /^([a-z]+)(?:\([^\r\n)]+\))?(!)?:\s+(.+)$/.exec(subject);
    let kind = conventional?.[1] || 'other';
    let impact = conventional?.[2] || /^BREAKING[ -]CHANGE:\s/m.test(body) ? 'major' : kind === 'feat' ? 'minor' : ['fix','perf','revert'].includes(kind) ? 'patch' : 'none';
    if (order.indexOf(impact)>order.indexOf(bump)) bump=impact;
    return {sha,subject,kind,impact};
  });
  return {bump,commits,unclassified:commits.filter(c=>c.kind==='other').length};
}
export function releaseMarkdown(plan) {
  const lines = [`# Release plan: ${plan.current} → ${plan.next}`, '', `- Suggested bump: ${plan.bump}`, `- Baseline: ${plan.baseline || 'repository history'}`, `- Candidate HEAD: ${plan.head}`, `- Non-conventional commits requiring manual review: ${plan.unclassified}`, '', '## Changes'];
  for (const commit of plan.commits) lines.push(`- ${commit.subject.replace(/[\r\n]/g,' ')} (${commit.sha.slice(0,8)})`);
  if (!plan.commits.length) lines.push('- No commits since baseline.');
  lines.push('', 'Review breaking changes, migrations, tests, release notes and rollback before publishing. No version file, tag, branch or remote has been changed.');
  return lines.join('\n')+'\n';
}
export async function planRelease(root,{current,from}={}) {
  const tags = (await git(root,'tag','--merged','HEAD','--sort=-version:refname')).split('\n').filter(t=>stable.test(t));
  const baseline = from || tags[0] || null;
  if (baseline) {
    // Require a revision that is an ancestor; never interpret an arbitrary flag as a revision.
    if (baseline.startsWith('-')) throw new Error('Invalid baseline');
    const sha = await git(root,'rev-parse','--verify',baseline+'^{commit}');
    await git(root,'merge-base','--is-ancestor',sha,'HEAD');
    from = sha;
  }
  if (!current) {
    if (baseline && stable.test(baseline)) current=baseline.replace(/^v/,'');
    else {
      try { current=JSON.parse(await readFile(join(root,'package.json'),'utf8')).version; }
      catch { throw new Error('No stable version tag or package version; specify --current X.Y.Z'); }
    }
  }
  parseVersion(current);
  const raw = await git(root,'log','--format=%H%x00%s%x00%b%x00',...(from?[from+'..HEAD']:[]),'--');
  const fields = raw.split('\0');
  const entries = [];
  for(let i=0;i+2<fields.length;i+=3) entries.push({sha:fields[i].trim(),subject:fields[i+1],body:fields[i+2]});
  const result = classify(entries);
  return {current:current.replace(/^v/,''),next:nextVersion(current,result.bump),baseline,head:await git(root,'rev-parse','HEAD'),...result};
}
