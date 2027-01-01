export function renderReport(s) {
  const oneLine = value => String(value ?? '').replace(/[\r\n]+/g,' ').slice(0,2000);
  const evidenceLine = e => typeof e === 'string' ? oneLine(e) : oneLine(e.id+' ['+e.scope+'/'+e.status+'] '+e.details+' (gates: '+e.checkIds.join(', ')+')');
  const lines = [`# Autonomous run ${s.id}`, '', `- Goal: ${oneLine(s.goal.title)}`, `- Status: ${s.status}`, `- Branch: ${s.branch}`, `- Base: ${s.base}`, `- Candidate: ${s.expectedHead}`, `- Agent calls: ${s.agentCalls}`, `- Reported tokens: ${s.reportedTokens} (unknown calls: ${s.unknownUsageCalls})`, ''];
  lines.push('- Comparative savings: Not measured in this receipt. See project stats for available evidence.');
  if (s.status==='blocked' && (s.unverifiedEdits || s.unknownUsageCalls)) {
    lines.push('- Unverified candidate: '+oneLine(s.worktree),
      '- Inspect git status and git diff HEAD in that worktree. Preserve untracked files. Do not copy over the main checkout.',
      '- Unknown usage must be reconciled before further dispatch.');
  }
  if (s.execution?.noCommit) lines.push('- No commit requested. Candidate worktree: '+oneLine(s.worktree));
  if (s.execution) lines.push('- Execution: '+oneLine(s.execution.mode)+' — '+oneLine(s.execution.reason),
    '- Skills selected: '+s.execution.selectedSkills.join(', '));
  for (const recovery of s.recoveries || []) lines.push('- Resume after call '+recovery.call+' — '+oneLine(recovery.reason));
  if (s.execution?.fallback) lines.push('- Direct fallback — '+oneLine(s.execution.fallback));
  if (s.pending) lines.push('- Retained '+s.pending.stage+' snapshot '+s.pending.tree+' with '+Object.keys(s.pending.passed).length+' reusable checks.');
  if (s.partialTree) lines.push('- Partial implementation retained at tree '+s.partialTree);
  if (s.agentUsage?.length) {
    lines.push('- Budget consumed: '+s.budgetTokens+'/'+s.config.limits.maxReportedTokens, '', '## Agent usage');
    for (const c of s.agentUsage) lines.push(`- Call ${c.n} ${c.role}: input ${c.inputTokens ?? 'unknown'}, cached input ${c.cachedInputTokens ?? 'unknown'}, output ${c.outputTokens ?? 'unknown'}, reasoning ${c.reasoningOutputTokens ?? 'unknown'}, budget ${c.known?c.budgetTokens:'unknown'}, tools ${c.toolCalls ?? 'unknown'}, duration ${c.elapsedMs} ms, prompt bytes ${c.promptBytes ?? "unknown"}, supplied skills ${c.skillsSupplied?.map(x=>x.id).join(", ") || "none"}, provider-confirmed use ${c.skillsUsed?.join(", ") || "unconfirmed"}`);
  }
  lines.push('', '## Accepted tasks');
  for (const task of s.completed) {
    lines.push(`- ${oneLine(task.title)} — ${task.commit?.slice(0,8) ?? 'uncommitted'}`);
    for (const evidence of task.evidence) lines.push(`  - Evidence: ${evidenceLine(evidence)}`);
  }
  if (!s.completed.length) lines.push('- None.');
  if (s.verification) {
    lines.push('', '## Verification profile');
    lines.push('- Policy: '+oneLine(s.config?.verification?.mode || 'legacy mandatory checks'));
    lines.push('- User constraints: '+(s.verification.constraints?.length ? s.verification.constraints.map(c=>oneLine(c.kind+' '+c.profile+' ('+c.source+')')).join('; ') : 'none detected in the goal text'));
    if (!s.verification.decisions?.length) lines.push('- No verification stage has run.');
    for (const decision of s.verification.decisions || []) {
      lines.push(`- ${oneLine(decision.stage)}: selected ${decision.selectedProfile}; required ${decision.requiredProfile}; maximum ${decision.maxProfile}; risk ${decision.risk}.`);
      for (const reason of decision.reasons || []) lines.push('  - '+oneLine(reason));
      lines.push('  - Ran: '+(decision.ran?.length ? decision.ran.join(', ') : 'none')+'; skipped: '+(decision.skipped?.length ? decision.skipped.join(', ') : 'none'));
    }
  }
  lines.push('', '## Findings and repair history');
  for (const incident of s.incidents || []) lines.push(`- ${oneLine(incident.kind)}: ${oneLine(incident.message)}`);
  if (!s.incidents?.length) lines.push('- No recorded gate or review rejections.');
  if (s.finalEvidence?.length) {
    lines.push('', '## Final acceptance evidence');
    for (const item of s.finalEvidence) lines.push('- '+evidenceLine(item));
  }
  if (s.gateHistory?.length) {
    lines.push('', '## Gate receipts');
    for (const h of s.gateHistory) {
      lines.push('- '+h.stage+' '+(h.tree || '').slice(0,12)+' domains: '+h.domains.join(', ')+'; skipped: '+(h.skipped.join(', ') || 'none'));
      for (const [id,reason] of Object.entries(h.skippedReasons || {})) lines.push('  - Skipped '+id+': '+oneLine(reason));
      if (h.verification) lines.push('  - Profile: '+h.verification.selectedProfile+' (required '+h.verification.requiredProfile+', maximum '+h.verification.maxProfile+').');
      for (const c of h.checks) {
        lines.push('  - '+c.id+' ['+c.scope+']: '+(c.passed ? 'PASS' : 'FAIL')+(c.reused ? ' (reused same tree)' : '')+'; log #'+c.seq);
        if (c.argv) lines.push('    - Command: '+oneLine(JSON.stringify(c.argv)));
        if(c.runtime) {
          lines.push('    - Runtime readiness: '+(c.runtime.ready?'ready in '+c.runtime.readyMs+' ms':'not ready')+'; duration '+c.runtime.durationMs+' ms; server log: '+oneLine(c.runtime.serverLog));
          if (c.runtime.browser) {
            const viewports = c.runtime.browser.viewports || [];
            lines.push('    - Browser QA: '+oneLine(c.runtime.browser.tool)+'; test: '+oneLine(c.runtime.browser.testFile)+'; projects: '+((c.runtime.browser.projects || []).join(', ') || 'not resolved'));
            if (viewports.length) lines.push('    - Viewports: '+viewports.map(p=>oneLine(typeof p === 'string' ? p : `${p.name} ${p.width}x${p.height}`)).join(', '));
            lines.push('    - Screenshots: '+((c.runtime.browser.screenshots || []).map(a=>oneLine(a.path || a.name)).join(', ') || 'none'));
            if (c.runtime.browser.overflows?.length) lines.push('    - Horizontal overflow: '+c.runtime.browser.overflows.map(item=>oneLine(`${item.project} ${item.route} (${item.document}px / ${item.viewport}px)`)).join('; '));
            if (c.runtime.browser.errors?.length) lines.push('    - Browser errors: '+c.runtime.browser.errors.map(oneLine).join('; '));
            lines.push('    - Independent visual review: '+oneLine(c.runtime.browser.visualReview || 'not-performed'));
          }
          for(const a of c.runtime.artifacts) lines.push('    - Artifact: '+oneLine(a.path)+' ('+a.bytes+' bytes; SHA-256 '+a.sha256+')');
        }
      }
    }
  }
  const baseline = s.gateHistory?.find(h=>h.stage==='baseline');
  if (baseline) {
    const final = s.gateHistory.findLast(h=>h.stage==='final');
    lines.push('', '## Runtime QA before / after (baseline is not acceptance)');
    for (const before of baseline.checks) {
      const after = final?.checks.find(c=>c.id===before.id && c.runtime);
      lines.push('- '+before.id+': '+(before.passed?'PASS':'FAIL')+' → '+(after?(after.passed?'PASS':'FAIL'):'NOT VERIFIED')+' (baseline '+baseline.tree.slice(0,12)+'; final '+(final?.tree.slice(0,12)||'none')+')');
    }
  }
  const lessons = (s.incidents || []).filter(i => i.resolvedBy);
  if (lessons.length) {
    lines.push('', '## Learning candidates (owner review required)');
    for (const i of lessons) lines.push('- '+oneLine(i.kind)+' → '+i.resolvedBy+': '+oneLine(i.learning));
  }
  if (s.supervision) {
    lines.push('', '## Supervised discovery (candidates, not verified defects)');
    for (const f of s.supervision.findings) lines.push('- '+oneLine(f.id+' ['+f.disposition+'/'+f.category+'] '+f.title+' — '+f.path+' @ '+f.commit.slice(0,8)+': '+f.rationale));
    if (!s.supervision.findings.length) lines.push('- No candidates recorded.');
    lines.push('', '## Checkpoint decisions');
    for (const d of s.supervision.decisions) lines.push('- '+oneLine(d.action+' @ '+d.commit.slice(0,8)+': '+d.reason+'; added: '+d.added.join(', ')));
    lines.push('- Supervision calls: '+s.supervision.replans+'/'+s.supervision.limits.maxReplans);
  }
  if(s.parallel) {
    lines.push('', '## Parallel execution waves');
    if(!s.parallel.waves.length) lines.push('- No independent wave admitted; tasks executed sequentially.');
    for(const wave of s.parallel.waves) {
      lines.push('- Wave '+wave.id+' ['+wave.status+'] base '+wave.base.slice(0,12)+(wave.error?': '+oneLine(wave.error):''));
      for(const w of wave.workers) {
        lines.push('  - Task '+(w.index+1)+' ['+w.status+'] '+oneLine(w.branch)+'; tokens: '+(w.reportedTokens??'unknown'));
        if(w.sha256) lines.push('    - Patch SHA-256: '+w.sha256+'; paths: '+oneLine(w.paths.join(', ')));
        if(w.acceptedCommit) lines.push('    - Accepted integration commit: '+w.acceptedCommit);
      }
    }
    if(s.parallel.disabled) lines.push('- Parallel dispatch disabled after rejected or abandoned wave; retained worker worktrees require inspection.');
  }
  if(s.resources) {
    lines.push('', '## Intelligent resource management', '- Mode: '+s.config.resources.mode);
    for(const c of s.resources.calls) lines.push('- Call '+c.n+' '+c.role+' ['+c.level+'/'+c.tier+'] '+oneLine(c.model)+'; task '+(c.taskIndex===null?'run':c.taskIndex+1)+'; '+(c.known?c.tokens:'unknown')+' tokens; '+c.elapsedMs+' ms; '+c.promptChars+' prompt characters');
    const byModel=new Map();
    for(const c of s.resources.calls) {
      if(!byModel.has(c.model)) byModel.set(c.model,{calls:0,tokens:0,unknown:0});
      const model=byModel.get(c.model);
      model.calls++;model.tokens+=c.tokens;if(!c.known) model.unknown++;
    }
    for(const [model,stats] of byModel) lines.push('- Model '+oneLine(model)+': '+stats.calls+' calls, '+stats.tokens+' reported tokens, '+stats.unknown+' unknown calls');
    for(const a of s.resources.alerts) lines.push('- '+oneLine(a.message));
    for(const [level,h] of Object.entries(s.resources.history)) lines.push('- Historical '+level+': '+h.count+' successful task samples, median '+h.median+' reported tokens');
    for(const a of s.resources.advisories) lines.push('- Deferred advisory (not authorized work): '+oneLine(a.text));
    if(s.resources.stop) lines.push('- Stop: '+oneLine(s.resources.stop));
  }
  if (s.providerPauses?.length) {
    lines.push('', '## Provider admission pauses');
    for (const pause of s.providerPauses) lines.push(`- Call ${pause.call} ${pause.role}: ${oneLine(pause.message)}; paused ${pause.pausedAt}; resumed ${pause.resumedAt}`);
  }
  if (s.question) lines.push('', '## Owner action',oneLine(s.question));
  lines.push('', 'Local report. Verify findings and redact private project details before sharing.');
  return lines.join('\n')+'\n';
}
