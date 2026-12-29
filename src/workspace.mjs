import { constants } from 'node:fs';
import { access, lstat, mkdir, open, realpath, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, isAbsolute, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { git } from './process.mjs';
import { roleContract } from './contracts.mjs';
import { providerCommand, resolveProviderCommand } from './command.mjs';
import { inspectCodexCLI } from './providers.mjs';

export class WorkspaceError extends Error {
  constructor(reason, action, cause) {
    super(`Workspace blocked: ${reason}${cause?.code ? ' (' + cause.code + ')' : ''}. ${action}`, {cause});
    this.hint = reason + '. ' + action;
  }
}

async function entry(path) {
  try { return await lstat(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function inside(root, path) {
  const part = relative(root, path);
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep);
}

// Resolve platform aliases (e.g. /var on macOS) before appending missing directories.
// An explicit override is a placement constraint. Never retry elsewhere on denial.
async function placement(root, env) {
  const override = env.AUTODEV_WORKTREE_ROOT;
  let parent = override ? resolve(override) : root;
  const missing = [];
  while (!await entry(parent)) {
    if (parent === dirname(parent)) throw new WorkspaceError('Missing workspace volume','Use a mounted directory.');
    missing.unshift(basename(parent));
    parent = dirname(parent);
  }
  if (!(await lstat(parent)).isDirectory()) {
    throw new WorkspaceError('Worktree parent is a symlink or non-directory', 'Choose a real directory or unset AUTODEV_WORKTREE_ROOT.');
  }
  try { await access(parent, constants.W_OK | constants.X_OK); }
  catch (error) {
    throw new WorkspaceError('Worktree parent is not writable', 'Use an authorized writable checkout or correct AUTODEV_WORKTREE_ROOT.',error);
  }
  const base = join(await realpath(parent), ...missing);
  if (override && inside(root,resolve(override)) && !inside(root,base)) {
    throw new WorkspaceError('Worktree parent redirects outside the project', 'Choose a directory without redirected ancestors.');
  }
  if (inside(join(root,'.git'),base) || inside(join(root,'.autodev'),base)) {
    throw new WorkspaceError('Worktree location overlaps project controls', 'Unset AUTODEV_WORKTREE_ROOT.');
  }
  return {base, local:inside(root,base)};
}

async function checkGitOperation(root) {
  const metadata = await git(root,'rev-parse','--absolute-git-dir');
  for (const name of ['index.lock','MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-apply','rebase-merge']) {
    if (await entry(join(metadata,name))) {
      throw new WorkspaceError('Pending Git operation ('+name+')', 'Inspect git status and finish the interrupted operation first.');
    }
  }
}

export async function checkTrackedFiles(cwd) {
  // Check regular index entries without following symlinks or reading file contents.
  const entries = await git(cwd,'ls-files','--stage','-z');
  const files = entries.split('\0').filter(line => line.startsWith('100'));
  for (let i=0; i<files.length; i+=32) {
    await Promise.all(files.slice(i,i+32).map(async line => {
      const file = join(cwd,line.slice(line.indexOf('\t')+1));
      try {
        if (!(await lstat(file)).isFile()) throw new Error('Expected regular file');
        await access(file,constants.R_OK);
      } catch (error) {
        throw new WorkspaceError('Tracked file missing or unreadable', 'Inspect git status, sparse checkout and read permissions.',error);
      }
    }));
  }
}

export async function inspectWorkspace(root, env = process.env, {locked = false} = {}) {
  try {
    await access(root, constants.R_OK | constants.X_OK);
    const common = await realpath(await git(root,'rev-parse','--path-format=absolute','--git-common-dir'));
    await access(common, constants.W_OK | constants.X_OK);
    await checkGitOperation(root);
    for (const path of [join(common,'autodev'),join(common,'autodev','runs')]) {
      const storage = await entry(path);
      if (storage && !storage.isDirectory()) {
        throw new WorkspaceError('Redirected or invalid run storage','Inspect autodev and runs in the Git common directory.');
      }
      if (storage && process.platform !== 'win32' && path === join(common,'autodev') && (storage.mode & 0o077)) {
        throw new WorkspaceError('Run storage is not private','Restrict the Git autodev directory to its owner.');
      }
      if (storage) await access(path, constants.R_OK | constants.W_OK | constants.X_OK);
    }
    if (!locked && await entry(join(common,'autodev','run.lock'))) {
      throw new WorkspaceError('Project run lock exists', 'Check status and the owner process. Use unlock only for a stale lock.');
    }
    if (await git(root,'--no-optional-locks','status','--porcelain','--untracked-files=normal')) {
      throw new WorkspaceError('Project must have a clean committed working tree', 'Preserve local edits and commit reviewed changes before starting.');
    }
    try { await git(root,'rev-parse','--verify','HEAD'); }
    catch (error) {
      throw new WorkspaceError('Project has no accessible HEAD', 'Check the repository and create an initial commit if needed.', error);
    }
    if (!await git(root,'ls-files','--','.autodev/config.json')) {
      throw new WorkspaceError('Project configuration is not tracked', 'Review and commit .autodev/config.json.');
    }
    await checkTrackedFiles(root);
    const configPath = join(root,'.autodev','config.json');
    if (await realpath(configPath) !== configPath) {
      throw new WorkspaceError('Redirected project configuration','Use a regular tracked .autodev/config.json.');
    }
    const location = await placement(root,env);
    if (inside(common,location.base)) {
      throw new WorkspaceError('Worktree location overlaps shared Git metadata','Unset AUTODEV_WORKTREE_ROOT.');
    }
    return {status:'accessible', common, ...location};
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError('Cannot access project, Git metadata or worktree parent', 'Open the project in an authorized writable workspace and check AUTODEV_WORKTREE_ROOT.', error);
  }
}

export async function createCandidateRoot(location, id) {
  try {
    await mkdir(location.base,{recursive:true,mode:0o700});
    if (await realpath(location.base) !== location.base) throw new Error('Parent changed');
    if (!location.local) return join(location.base,id);
    // The ignore file belongs to this single run. Never edit repository ignore rules.
    const container = join(location.base,'.agent-orchestrator-'+id);
    await mkdir(container,{mode:0o700});
    await writeFile(join(container,'.gitignore'),'/.gitignore\n/candidate/\n/candidate-w*-t*/\n',{flag:'wx',mode:0o600});
    return join(container,'candidate');
  } catch (error) {
    throw new WorkspaceError('Cannot reserve a private worktree directory', 'Inspect the selected parent and existing paths. Keep existing worktrees intact.',error);
  }
}

export async function addCandidate(root, candidate) {
  const {worktree,branch,expectedHead} = candidate;
  try {
    // git worktree add accepts an existing empty directory. Reserve ours exclusively.
    await mkdir(worktree,{mode:0o700});
    await git(root,'worktree','add','-b',branch,worktree,expectedHead);
  } catch (error) {
    throw new WorkspaceError('Cannot create candidate '+branch, 'Inspect git worktree list, branch names and Git write permissions. Retain any partial checkout.',error);
  }
}

export async function checkCandidateIdentity(project, candidate) {
  try {
    const path = await realpath(candidate.worktree);
    await checkGitOperation(path);
    const top = await git(path,'rev-parse','--show-toplevel');
    const common = await git(path,'rev-parse','--path-format=absolute','--git-common-dir');
    if (path === project.root || await realpath(top) !== path ||
        await realpath(common) !== await realpath(dirname(project.dir)) ||
        await git(path,'branch','--show-current') !== candidate.branch ||
        await git(path,'rev-parse','HEAD') !== candidate.expectedHead) {
      throw new Error('Candidate identity mismatch');
    }
    const records = await git(project.root,'worktree','list','--porcelain','-z');
    if (!records.split('\0\0').some(record => record.startsWith('worktree '+path+'\0') &&
        record.split('\0').includes('branch refs/heads/'+candidate.branch))) throw new Error('Unregistered candidate');
    return path;
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError('Candidate missing or worktree, branch or HEAD changed', 'Inspect git worktree list and restore the original candidate before resuming.',error);
  }
}

async function probeWrite(directory) {
  const name = join(directory,'.autodev-probe-'+randomUUID());
  const handle = await open(name,'wx+',0o600);
  try {
    const marker = Buffer.from(randomUUID());
    await handle.writeFile(marker);
    const read = Buffer.alloc(marker.length);
    await handle.read(read,0,read.length,0);
    if (!read.equals(marker)) throw new Error('Probe readback mismatch');
  } finally {
    try {
      const owned = await handle.stat();
      const current = await lstat(name);
      if (owned.dev !== current.dev || owned.ino !== current.ino) throw new Error('Probe replaced');
      await unlink(name);
    } finally { await handle.close(); }
  }
}

export async function checkRoleAccess(cwd, role, paths = []) {
  const write = roleContract(role).sandbox === 'workspace-write';
  try {
    await access(cwd, constants.R_OK | constants.X_OK);
    const file = join(cwd,'.autodev','config.json');
    if (await realpath(file) !== file) throw new Error('Redirected config');
    const handle = await open(file,'r');
    try {
      if (!(await handle.read(Buffer.alloc(1),0,1,0)).bytesRead) throw new Error('Empty config');
    } finally { await handle.close(); }
    const directories = new Set([cwd]);
    for (const path of paths) {
      let target = resolve(cwd,path);
      if (!inside(cwd,target)) throw new Error('Outside workspace');
      while (!await entry(target)) {
        if (target === cwd) throw new Error('Missing workspace');
        target = dirname(target);
      }
      if (await realpath(target) !== target) throw new Error('Redirected scope');
      const info = await lstat(target);
      if (!info.isFile() && !info.isDirectory()) throw new Error('Unsupported path');
      await access(target, constants.R_OK | (write ? constants.W_OK : 0));
      directories.add(info.isDirectory() ? target : dirname(target));
    }
    if (write) for (const directory of directories) await probeWrite(directory);
  } catch (error) {
    throw new WorkspaceError(role+' candidate '+(write?'read/write':'read')+' probe failed',
      'Check candidate access, declared paths, symlinks and sandbox restrictions before retrying.',error);
  }
}

export async function checkProvider(cwd, config) {
  const provider = providerCommand(config);
  if (!await resolveProviderCommand(provider.command,cwd)) {
    throw new WorkspaceError(provider.name+' executable unavailable in candidate', 'Check PATH or configure an accessible absolute executable.');
  }
  if (!config.provider || config.provider.kind==='codex') {
    try { await inspectCodexCLI(config.codex.command,cwd); }
    catch (error) {
      throw new WorkspaceError('Codex CLI argument compatibility failed',
        'Check the installed codex --help and codex exec --help before retrying.',error);
    }
  }
}
