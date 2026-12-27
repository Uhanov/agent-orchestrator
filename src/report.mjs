export function renderReport(s) {
  const oneLine = value => String(value ?? '').replace(/[\r\n]+/g,' ').slice(0,2000);
  const evidenceLine = e => typeof e === 'string' ? oneLine(e) : oneLine(e.id+' ['+e.scope+'/'+e.status+'] '+e.details+' (gates: '+e.checkIds.join(', ')+')');
  const lines = [`# Autonomous run ${s.id}`, '', `- Goal: ${oneLine(s.goal.title)}`, `- Status: ${s.status}`, `- Branch: ${s.branch}`, `- Base: ${s.base}`, `- Candidate: ${s.expectedHead}`, `- Agent calls: ${s.agentCalls}`, `- Reported tokens: ${s.reportedTokens} (unknown calls: ${s.unknownUsageCalls})`, '', '## Accepted tasks'];
  for (const task of s.completed) {
    lines.push(`- ${oneLine(task.title)} — ${task.commit.slice(0,8)}`);
    for (const evidence of task.evidence) lines.push(`  - Evidence: ${evidenceLine(evidence)}`);
  }
  if (!s.completed.length) lines.push('- None.');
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
      lines.push('- '+h.stage+' '+h.tree.slice(0,12)+' domains: '+h.domains.join(', ')+'; skipped: '+(h.skipped.join(', ') || 'none'));
      for (const c of h.checks) lines.push('  - '+c.id+' ['+c.scope+']: '+(c.passed ? 'PASS' : 'FAIL')+(c.reused ? ' (reused same tree)' : '')+'; log #'+c.seq);
    }
  }
  const lessons = (s.incidents || []).filter(i => i.resolvedBy);
  if (lessons.length) {
    lines.push('', '## Learning candidates (owner review required)');
    for (const i of lessons) lines.push('- '+oneLine(i.kind)+' → '+i.resolvedBy+': '+oneLine(i.learning));
  }
  if (s.question) lines.push('', '## Owner action',oneLine(s.question));
  lines.push('', 'Local report. Verify findings and redact private project details before sharing.');
  return lines.join('\n')+'\n';
}
