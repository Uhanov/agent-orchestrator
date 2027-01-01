import {homedir} from 'node:os';
import {join,delimiter,isAbsolute,sep} from 'node:path';
import {realpath} from 'node:fs/promises';
import {inspectCodexCLI} from './providers.mjs';
import {resolveProviderCommand} from './command.mjs';

const names='sessions preserveContext resume recover stream tokens planning subagents roles parallel model effort skills mcp tools tests context stop continue cancel progress budget isolation independentReview'.split(' ');
const axes=['client','observe','initiate','control','managed'];
const statuses=['supported','unsupported','unknown','unavailable'];

// Evidence applies to one surface only. A CLI command never grants chat control.
export function registry(scope, evidence={}) {
  const capabilities={};
  for(const name of names) {
    const row={};
    for(const axis of axes) {
      const status=evidence[name]?.[axis]??'unknown';
      if(!statuses.includes(status)) throw Error('Invalid capability status');
      row[axis]=status;
    }
    capabilities[name]=row;
  }
  return {version:1,scope,observedAt:new Date().toISOString(),capabilities};
}

export function resolveCapability(report,name,{required=false,operation='initiate',allowManaged=false}={}) {
  if(!required) return 'Not Required';
  const row=report.capabilities[name];
  if(!row || !['observe','initiate','control'].includes(operation)) return 'Unavailable';
  if(row[operation]==='supported') return 'Native';
  if(allowManaged && row.managed==='supported') return 'Managed';
  return 'Unavailable';
}

export function codexRegistry(root,snapshot,cli,managed=null) {
  const session=snapshot?.session;
  const live=snapshot?.liveUpdate===true;
  const evidence={};
  for(const name of names) evidence[name]={initiate:'unsupported',control:'unsupported'};
  const seen=name=>Object.assign(evidence[name],{client:'supported',observe:'supported'});
  if(session) {
    seen('sessions');
    if(snapshot.sessionUsage?.total!=null) seen('tokens');
    for(const signal of snapshot.signals||[]) seen(signal);
  } else evidence.sessions.observe=snapshot?.status?.includes('unavailable')?'unavailable':'unknown';
  if(live && session) seen('stream');
  else if(snapshot?.scope==='unavailable') evidence.stream.observe='unavailable';
  for(const name of ['planning','roles','parallel','model','skills','tools','tests','budget','isolation','independentReview','recover','progress'])
    evidence[name].managed=managed==null?'unknown':managed?'supported':'unavailable';
  const separate={};
  if(cli?.status==='supported') {
    for(const [command,name] of [['resume','resume'],['mcp','mcp'],['fork','preserveContext']])
      if((cli.commands||[]).includes(command)) separate[name]={client:'supported'};
    if(cli.model) separate.model={client:'supported'};
    if(cli.sandbox) separate.isolation={client:'supported'};
    if(cli.json) separate.stream={client:'supported'};
  }
  const value={...registry({workspace:root,client:session?'Codex':null,surface:'passive',session:session??null,
    threadMatch:snapshot?.threadMatch??null,observation:snapshot?.scope??'unavailable'},evidence),cli:cli && {...cli,
      capabilities:registry({surface:'separate-cli'},separate).capabilities}};
  value.strategy=session?'Native':'Unavailable';
  value.management='unavailable for the existing chat';
  return value;
}

export async function discoverCapabilities(diagnosis,env=process.env) {
  const root=diagnosis.root;
  if(diagnosis.provider?.adapter?.kind==='json-cli') {
    const adapter=diagnosis.provider.adapter;
    const available=diagnosis.validation?.passed&&diagnosis.workspace.status==='accessible'&&diagnosis.provider.status==='available';
    const result=registry({surface:'managed-dispatch',client:adapter.name},Object.fromEntries(
      Object.entries({roles:true,planning:true,tests:true,budget:true,tokens:adapter.usage,
        model:adapter.modelSelection,parallel:adapter.parallel,effort:adapter.effort,isolation:adapter.sandbox.length===2})
        .map(([key,declared])=>[key,{managed:available&&declared?'supported':'unknown'}])));
    return {...result,adapter};
  }
  let snapshot;
  const {observe}=await import('./observe.mjs');
  await observe(root,{once:true,home:env.CODEX_HOME||join(homedir(),'.codex'),thread:env.CODEX_THREAD_ID||'',
    cache:env.AUTODEV_STATS_DIR,emit:r=>{snapshot=r;}}).catch(()=>{});
  // Probe only the standalone PATH client, never configured wrappers or project executables.
  const path=(env.PATH||'').split(delimiter).filter(isAbsolute).join(delimiter);
  const binary=path && await resolveProviderCommand(['codex'],root,{PATH:path});
  const file=binary && await realpath(binary).catch(()=>null);
  let cli={status:'unavailable'};
  if(file && ![file,binary].some(p=>p.startsWith(root+sep) || p.includes(sep+'node_modules'+sep+'.bin'+sep))) {
    try {
      const info=await inspectCodexCLI([binary],root);
      cli={status:'supported',version:/^codex-cli [\w.+-]+$/.test(info.version)?info.version:null,
        commands:info.commands,model:!!info.flags.model,sandbox:!!info.flags.sandbox,json:info.json};
    } catch {cli={status:'unknown'};}
  }
  const report=codexRegistry(root,snapshot,cli,diagnosis.validation?.passed && diagnosis.workspace.status==='accessible' &&
    diagnosis.provider.status==='available' && (diagnosis.provider.name!=='Codex CLI' ||
      (binary===diagnosis.provider.path && cli.status==='supported')));
  return {...report,guardian:snapshot?.guardian,usage:snapshot?.sessionUsage};
}

export function executionStrategy(report,{explicitManaged=false,required=[],permitManaged=true}={}) {
  const native=required.length>0 && required.every(name=>report?.capabilities?.[name]?.initiate==='supported');
  const managed=permitManaged && required.length>0 && required.every(name=>report?.capabilities?.[name]?.managed==='supported');
  if(native && managed) return 'Native + Managed';
  if(native) return 'Native';
  if(explicitManaged && managed) return 'Managed';
  if(required.length===0 && report?.scope?.surface==='passive' && report.scope.session) return 'Native';
  return 'Unavailable';
}
