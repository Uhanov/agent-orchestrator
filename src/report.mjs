export function renderReport(s) {
  const oneLine = value => String(value ?? '').replace(/[\r\n]+/g,' ').slice(0,2000);
  const lines = [`# Autonomous run ${s.id}`, '', `- Goal: ${oneLine(s.goal.title)}`, `- Status: ${s.status}`, `- Branch: ${s.branch}`, `- Base: ${s.base}`, `- Candidate: ${s.expectedHead}`, `- Agent calls: ${s.agentCalls}`, `- Reported tokens: ${s.reportedTokens} (unknown calls: ${s.unknownUsageCalls})`, '', '## Accepted tasks'];
  for (const task of s.completed) {
    lines.push(`- ${oneLine(task.title)} — ${task.commit.slice(0,8)}`);
    for (const evidence of task.evidence) lines.push(`  - Evidence: ${oneLine(evidence)}`);
  }
  if (!s.completed.length) lines.push('- None.');
  lines.push('', '## Findings and repair history');
  for (const incident of s.incidents || []) lines.push(`- ${oneLine(incident.kind)}: ${oneLine(incident.message)}`);
  if (!s.incidents?.length) lines.push('- No recorded gate or review rejections.');
  if (s.finalEvidence?.length) {
    lines.push('', '## Final acceptance evidence');
    for (const item of s.finalEvidence) lines.push('- '+oneLine(item));
  }
  if (s.question) lines.push('', '## Owner action',oneLine(s.question));
  lines.push('', 'Local report. Verify findings and redact private project details before sharing.');
  return lines.join('\n')+'\n';
}
