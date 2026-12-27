import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function execute(argv, { cwd, timeoutMs = 60_000, maxBytes = 8 * 1024 * 1024, log, env = process.env } = {}) {
  if (!Array.isArray(argv) || argv.length === 0 || !argv.every(x => typeof x === 'string')) throw new Error('Expected argv array');
  let child;
  const output = { stdout: '', stderr: '', code: null, timedOut: false, overflow: false, interrupted: false };
  let bytes = 0;
  await new Promise((resolve, reject) => {
    const group = process.platform !== 'win32';
    child = spawn(argv[0], argv.slice(1), { cwd, env, shell: false, detached: group, stdio: ['ignore', 'pipe', 'pipe'] });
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
      bytes += chunk.length;
      if (bytes > maxBytes) { output.overflow = true; terminate(); return; }
      output[stream] += chunk.toString('utf8');
    };
    child.stdout.on('data', consume('stdout'));
    child.stderr.on('data', consume('stderr'));
    child.once('error', error => { cleanup(); reject(error); });
    child.once('close', code => { cleanup(); output.code = code; resolve(); });
  });
  if (log) {
    await mkdir(dirname(log), { recursive: true, mode: 0o700 });
    await writeFile(log, JSON.stringify(output, null, 2), { mode: 0o600 });
  }
  return output;
}
export function passed(result) { return result.code === 0 && !result.timedOut && !result.overflow && !result.interrupted; }
export async function git(cwd, ...args) {
  const result = await execute(['git', ...args], { cwd });
  if (!passed(result)) throw new Error(`git ${args[0]} failed: ${result.stderr.slice(-2000)}`);
  return result.stdout.trimEnd();
}
