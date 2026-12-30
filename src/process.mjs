import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { dirname } from 'node:path';

export function groupExists(pid) {
  try { process.kill(-pid,0); return true; }
  catch(e) { if(e.code==='ESRCH') return false; throw e; }
}
function waitForExit(child, wait) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, wait);
    function onExit() {
      clearTimeout(timer);
      resolve(true);
    }
    child.once('exit', onExit);
  });
}
export async function stopGroup(pid, child) {
  if (!pid || (!child && !groupExists(pid))) return;
  const signal=s=>{try {process.kill(-pid,s);} catch(e){if(e.code!=='ESRCH') throw e;}};
  for (const [sig,wait] of [['SIGTERM',750],['SIGKILL',500]]) {
    signal(sig);
    const until=Date.now()+wait;
    // Wait for reap before probing. Descendants can keep stdio open past exit.
    if (child && !await waitForExit(child,wait)) continue;
    while(groupExists(pid) && Date.now()<until) await sleep(25);
    if(!groupExists(pid)) return;
  }
  throw new Error('QA process-group cleanup uncertain; inspect before resuming.');
}
export async function execute(argv, { cwd, timeoutMs = 60_000, maxBytes = 8 * 1024 * 1024, log, input, env = process.env, ensureGroupExit = false } = {}) {
  if (!Array.isArray(argv) || argv.length === 0 || !argv.every(x => typeof x === 'string')) throw new Error('Expected argv array');
  let child;
  const output = { stdout: '', stderr: '', code: null, timedOut: false, overflow: false, interrupted: false };
  let bytes = 0;
  await new Promise((resolve, reject) => {
    const group = process.platform !== 'win32';
    child = spawn(argv[0], argv.slice(1), { cwd, env, shell: false, detached: group, stdio: [input===undefined?'ignore':'pipe', 'pipe', 'pipe'] });
    let killing = false, forceTimer;
    const terminate = () => {
      if (killing) return;
      killing = true;
      const signal = sig => { try { group ? process.kill(-child.pid, sig) : child.kill(sig); } catch {} };
      signal('SIGTERM');
      forceTimer = setTimeout(() => signal('SIGKILL'), 1_000);
    };
    const interrupt = () => { output.interrupted = true; terminate(); };
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', interrupt);
    const cleanup = () => { clearTimeout(timer); clearTimeout(forceTimer); process.off('SIGINT', interrupt); process.off('SIGTERM', interrupt); };
    const timer = setTimeout(() => { output.timedOut = true; terminate(); }, timeoutMs);
    const consume = stream => chunk => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > maxBytes) { output.overflow = true; terminate(); return; }
      output[stream] += chunk.toString('utf8');
    };
    child.stdout.setEncoding('utf8').on('data', consume('stdout'));
    child.stderr.setEncoding('utf8').on('data', consume('stderr'));
    child.once('error', error => { cleanup(); reject(error); });
    if (child.stdin) {
      // A CLI can exit before reading the prompt. Never treat a broken pipe as success.
      child.stdin.once('error', () => { output.inputFailed=true; });
      child.stdin.end(input, 'utf8');
    }
    child.once('close', code => { cleanup(); output.code = code; resolve(); });
  });
  if ((ensureGroupExit || output.timedOut || output.interrupted || output.overflow) && process.platform!=='win32' && child.pid && groupExists(child.pid)) {
    await stopGroup(child.pid);
    output.code=1;
    output.stderr+='\nScenario left background processes; cleaned up and rejected.';
  }
  if (log) {
    await mkdir(dirname(log), { recursive: true, mode: 0o700 });
    await writeFile(log, JSON.stringify(output, null, 2), { mode: 0o600 });
  }
  return output;
}
export function passed(result) { return result.code === 0 && !result.inputFailed && !result.timedOut && !result.overflow && !result.interrupted; }
export async function git(cwd, ...args) {
  const result = await execute(['git', ...args], { cwd });
  if (!passed(result)) throw new Error(`git ${args[0]} failed: ${result.stderr.slice(-2000)}`);
  return result.stdout.trimEnd();
}
