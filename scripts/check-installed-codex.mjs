// Optional local smoke check. Only --help and --version are executed.
import assert from 'node:assert/strict';
import { inspectCodexCLI, codexArgumentPrefix } from '../src/providers.mjs';

const command=[process.argv[2] || 'codex'];
const capabilities=await inspectCodexCLI(command,process.cwd());
assert.match(capabilities.version,/codex-cli/);
const prefix=codexArgumentPrefix(command,capabilities,{sandbox:'read-only',cwd:process.cwd()});
assert.equal(prefix.at(-1),'exec');
assert.ok(prefix.includes('--ask-for-approval') && prefix.includes('never'));
console.log(capabilities);
