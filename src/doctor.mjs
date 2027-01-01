import {adapterCapabilities} from './providers.mjs';
import { readFile, readdir, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { providerCommand, resolveProviderCommand } from './command.mjs'
import { git } from './process.mjs'
import { isDeepStrictEqual } from 'node:util'
import { inspectWorkspace, checkCandidateIdentity } from './workspace.mjs'
import { projectRoot, validateConfig } from './project.mjs'
import { browserTaskRequired, configuredBrowserCoverage, discoverBrowserQA } from './browser.mjs'

export { resolveProviderCommand }

const hasArgv = (command) =>
  Array.isArray(command) && command.length > 0 && command.every((value) => typeof value === 'string' && value.length > 0)

// Historical confirmation is separate from the current, provider-free preflight.
async function previousExecution(root, workspace, config) {
  const dir = join(workspace.common,'autodev')
  try {
    const ids = await readdir(join(dir,'runs'))
    const id = ids.filter(name => /^\d{14}-[a-f0-9]{8}$/.test(name)).sort().at(-1)
    if (!id) return null
    const path = join(dir,'runs',id,'state.json')
    if (await realpath(path) !== path) return null
    const state = JSON.parse(await readFile(path,'utf8'))
    if (state.id !== id || state.status !== 'ready' || state.inFlight || state.unknownUsageCalls !== 0 ||
        state.workspace?.root !== root || state.workspace.parent !== workspace.base ||
        !isDeepStrictEqual(state.config,config) || !state.finalEvidence?.length ||
        state.base !== await git(root,'rev-parse','HEAD')) return null
    const cwd = await checkCandidateIdentity({root,dir},state)
    if (await git(cwd,'--no-optional-locks','status','--porcelain','--untracked-files=normal')) return null
    return id
  } catch {
    // Removed, incomplete and unreadable run artifacts cannot prove execution.
    return null
  }
}

function result({ root, configState, validation, finalChecks, provider, browser, workspace = {status:'not-checked'}, previousRun = null, exitCode }) {
  return { root, configState, validation, finalChecks, provider, browser, workspace, exitCode,
    execution: { status: 'unverified', previousRun } }
}

import {discoverCapabilities} from './capabilities.mjs'
import {formatCapabilities} from './presentation.mjs'

export async function diagnoseProject(path, options={}) {
  const diagnosis=await diagnoseManaged(path,options)
  diagnosis.discovery=await discoverCapabilities(diagnosis,options.env)
  return diagnosis
}

async function diagnoseManaged(path, { env = process.env, platform = process.platform, goal = '' } = {}) {
  let root
  try {
    root = await projectRoot(path)
  } catch (error) {
    root = resolve(path)
    return result({
      root,
      configState: 'project-error',
      validation: {
        passed: false,
        message: error instanceof Error ? error.message : String(error),
      },
      finalChecks: { status: 'unknown', count: 0 },
      provider: { name: null, status: 'not-checked', path: null },
      browser: { status: 'unknown', tools: [], reason: 'Target project could not be inspected.' },
      exitCode: 2,
    })
  }
  let browserDiscovery;
  try { browserDiscovery = await discoverBrowserQA(root); }
  catch (error) { browserDiscovery = { tools: [], error: error instanceof Error ? error.message : String(error) }; }
  const configPath = join(root, '.autodev', 'config.json')
  let contents
  try {
    contents = await readFile(configPath, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return result({
        root,
        configState: 'missing',
        validation: { passed: false, message: 'not run; no project config was found' },
        finalChecks: { status: 'missing', count: 0 },
        provider: { name: null, status: 'not-checked', path: null },
        browser: { status: 'config-missing', tools: browserDiscovery.tools || [], ...(browserDiscovery.error ? { reason: browserDiscovery.error } : {}) },
        exitCode: 1,
      })
    }
    return result({
      root,
      configState: 'unreadable',
      validation: { passed: false, message: error instanceof Error ? error.message : String(error) },
      finalChecks: { status: 'unknown', count: 0 },
      provider: { name: null, status: 'not-checked', path: null },
      browser: { status: 'unknown', tools: browserDiscovery.tools || [], reason: 'Config could not be read.' },
      exitCode: 2,
    })
  }

  let config
  try {
    config = JSON.parse(contents)
  } catch (error) {
    return result({
      root,
      configState: 'found',
      validation: { passed: false, message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}` },
      finalChecks: { status: 'unknown', count: 0 },
      provider: { name: null, status: 'not-checked', path: null },
      browser: { status: 'unknown', tools: browserDiscovery.tools || [], reason: 'Config JSON is invalid.' },
      exitCode: 1,
    })
  }

  let validation = { passed: true, message: 'configuration is valid' }
  try {
    validateConfig(config)
  } catch (error) {
    validation = { passed: false, message: error instanceof Error ? error.message : String(error) }
  }

  const commands = Array.isArray(config?.checks?.final) ? config.checks.final : []
  const selectedProvider = providerCommand(config)
  let provider = { name: selectedProvider?.name ?? null, status: 'not-checked', path: null }
  if (selectedProvider && hasArgv(selectedProvider.command)) {
    const resolved = await resolveProviderCommand(selectedProvider.command, root, env, platform)
    provider = {
      name: selectedProvider.name,
      adapter:adapterCapabilities(config),
      status: resolved ? 'available' : 'unavailable',
      path: resolved,
    }
  }

  const finalChecks = { status: commands.length > 0 ? 'configured' : 'missing', count: commands.length }
  const browserCoverage = configuredBrowserCoverage(config)
  const browserRequired = browserTaskRequired({ title: goal })
  const browser = {
    status: browserRequired ? browserCoverage.configured ? 'configured-runtime-unverified' : 'missing-required-gate' : browserCoverage.configured ? 'configured-runtime-unverified' : 'not-required-for-this-diagnosis',
    required: browserRequired,
    coverage: browserCoverage,
    tools: browserDiscovery.tools || [],
    ...(browserRequired && !browserCoverage.configured ? { reason: browserDiscovery.suggested
      ? 'A browser gate is discoverable but not owner-approved in .autodev/config.json. Review `autodev setup --preview`, then apply with `autodev setup --apply`.'
      : 'No complete desktop/mobile browser gate is configured. Review the detected tool details and configure an owner-approved runtime gate.' } : {})
  }
  let workspace
  try {
    workspace = await inspectWorkspace(root, env)
  } catch (error) {
    workspace = { status:'blocked', reason:error.message }
  }
  const configured = validation.passed && finalChecks.status === 'configured' && provider.status === 'available' && (!browserRequired || browserCoverage.configured)
  return result({
    root,
    configState: 'found',
    validation,
    finalChecks,
    provider,
    browser,
    workspace,
    previousRun: configured && workspace.status === 'accessible' ? await previousExecution(root,workspace,config) : null,
    exitCode: configured && workspace.status === 'accessible' ? 0 : 1,
  })
}

export function formatDoctorReport(diagnosis) {
  const configText = {
    found: 'FOUND (.autodev/config.json)',
    missing: 'NOT FOUND',
    unreadable: 'UNREADABLE',
    'project-error': 'NOT INSPECTED (target is not a readable Git project)',
  }[diagnosis.configState]
  const validation = diagnosis.configState === 'missing'
    ? 'NOT RUN'
    : diagnosis.validation.passed
      ? 'PASS'
      : `FAIL — ${diagnosis.validation.message}`
  const finalChecks = diagnosis.finalChecks.status === 'configured'
    ? `CONFIGURED (${diagnosis.finalChecks.count} command${diagnosis.finalChecks.count === 1 ? '' : 's'})`
    : diagnosis.finalChecks.status === 'unknown'
      ? 'UNKNOWN (config could not be parsed or read)'
      : 'NOT CONFIGURED'
  const providerName = diagnosis.provider.name ?? 'NOT SELECTED'
  const providerCommand = {
    available: `AVAILABLE at ${diagnosis.provider.path}`,
    unavailable: 'UNAVAILABLE (executable not found locally)',
    'not-checked': 'NOT CHECKED (provider command is not configured or config could not be parsed)',
  }[diagnosis.provider.status]
  const ready = diagnosis.exitCode === 0
  const browserLines = []
  if (diagnosis.browser) {
    const b = diagnosis.browser
    const status = b.status === 'configured-runtime-unverified' ? 'CONFIGURED; RUNTIME NOT PROBED' : b.status === 'missing-required-gate' ? 'MISSING REQUIRED GATE' : b.status === 'config-missing' ? 'NOT CONFIGURED (project config missing)' : b.status === 'unknown' ? 'UNKNOWN' : 'NOT REQUIRED FOR CURRENT DIAGNOSIS'
    browserLines.push(`Browser QA: ${status}`)
    if (b.coverage) browserLines.push(`  Configured runtime gates: ${b.coverage.gateCount}; task/final: ${b.coverage.task ? 'yes' : 'no'}/${b.coverage.final ? 'yes' : 'no'}; desktop/mobile: ${b.coverage.desktop ? 'yes' : 'no'}/${b.coverage.mobile ? 'yes' : 'no'}`)
    for (const tool of b.tools || []) {
      const state = tool.installed ? 'installed' : tool.declared ? 'declared, CLI unavailable locally' : 'config/specs found, dependency declaration unknown'
      browserLines.push(`  ${tool.tool}: ${state}; config ${tool.config || 'not found'}; ${tool.tests.length} test file(s); setup proposal ${tool.setup.ready ? 'complete' : 'incomplete'}`)
      if (tool.scripts?.length) browserLines.push(`    Scripts: ${tool.scripts.map(script => script.name).join(', ')}`)
      browserLines.push('    Browser binary availability: NOT PROBED (doctor is read-only).')
      if (tool.setup.reasons.length) for (const reason of tool.setup.reasons) browserLines.push(`    - ${reason}`)
      if (tool.projects?.length) browserLines.push(`    Projects: ${tool.projects.map(project => `${project.name} (${project.type}${project.viewport ? ` ${project.viewport.width}x${project.viewport.height}` : project.device ? ` ${project.device}` : ''})`).join(', ')}`)
      if (tool.setup.ready && !b.coverage?.configured) browserLines.push('    Preview the owner-approved config addition with `autodev setup --preview`.')
    }
    if (b.reason) browserLines.push(`  Action: ${b.reason}`)
  }
  return [
    'Agent Orchestrator Doctor',
    `Project: ${diagnosis.root}`,
    ...formatCapabilities(diagnosis.discovery),
    `Configuration: ${configText}`,
    `Config validation: ${validation}`,
    `Mandatory final checks: ${finalChecks}`,
    `Provider: ${providerName}`,
    `Provider command: ${providerCommand}`,
    ...browserLines,
    'Provider authorization and model availability: NOT CHECKED (local-only diagnostic)',
    ...(diagnosis.provider.status === 'unavailable' ? ['Action: Check PATH or configure an accessible absolute provider executable.'] : []),
    'Workspace: ' + diagnosis.workspace.status.toUpperCase() + ' (local preflight)',
    ...(diagnosis.workspace.base ? ['Worktree parent: ' + diagnosis.workspace.base] : []),
    ...(diagnosis.workspace.reason ? [diagnosis.workspace.reason] : []),
    'Role requirements: read-only for planning and review, workspace-write for development.',
    'Execution: UNVERIFIED (candidate, provider sandbox and gates require run evidence)',
    ...(diagnosis.execution.previousRun ? ['Previous execution: CONFIRMED for run ' + diagnosis.execution.previousRun + ' on this base and configuration.'] : []),
    `Overall status: ${ready ? 'CONFIGURED' : diagnosis.exitCode === 2 ? 'ERROR' : 'NEEDS ATTENTION'}`,
    `Exit code: ${diagnosis.exitCode}`,
  ].join('\n')
}
