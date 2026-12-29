// Both provider adapters and admission recovery use the same permission boundary.
const planning = 'Plan only. Read-only access is sufficient. Translate the requested changes into tasks for Developer. Implementation, gate execution and commits belong to later stages. Return ready with tasks or blocked with a concrete missing prerequisite.';
const duties = {
  planner: planning,
  parallelPlanner: planning,
  developer: 'Edit the candidate now within the assigned scope, including focused test code. Leave edits unstaged. Return implemented with a summary when edits are complete, even though verification and commit are pending. Block only on an actual obstacle.',
  reviewer: 'Inspect the candidate and receipts read-only. Return a verdict and evidence for each requested ID. Only the orchestrator accepts work.',
  discovery: 'Inspect committed sources read-only and return findings.',
  supervisor: 'Inspect the checkpoint read-only and return finish, extend or blocked.'
};

export function roleContract(role) {
  if (!Object.hasOwn(duties, role)) throw new Error('Unsupported agent role');
  return { sandbox: role === 'developer' ? 'workspace-write' : 'read-only', duty: duties[role] };
}

// Numeric references have no target when the owner supplied only free text.
// Keep the original goal and every task criterion, including its evidence scope.
export function normalizeTasks(goal, tasks) {
  if (goal?.acceptance?.length !== 0 || !Array.isArray(tasks)) return tasks;
  return tasks.map(task => {
    const ids = task?.goalCriteria;
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every(Number.isSafeInteger))) return task;
    return {...task, goalCriteria: []};
  });
}
