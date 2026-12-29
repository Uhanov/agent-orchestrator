import { constants } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import { delimiter, extname, join, posix, resolve, win32 } from 'node:path'
import { projectRoot, validateConfig } from './project.mjs'
import { browserTaskRequired, configuredBrowserCoverage, discoverBrowserQA } from './browser.mjs'

const hasArgv = (command) =>
  Array.isArray(command) && command.length > 0 && command.every((value) => typeof value === 'string' && value.length > 0)

function providerCommand(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null
  if (config.provider === undefined || config.provider?.kind === 'codex') {
    return { name: 'Codex CLI', command: config.codex?.command }
  }
  if (config.provider?.kind === 'json-cli') {
    return { name: 'JSON CLI adapter', command: config.provider.command }
  }
  return { name: `Unsupported provider (${String(config.provider?.kind ?? 'unknown')})`, command: null }
}

function commandCandidates(command, root, env, platform) {
  const paths = platform === 'win32' ? win32 : posix
  const separator = platform === 'win32' ? ';' : delimiter
  const extensions =
    platform !== 'win32' || extname(command)
      ? ['']
      : (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';')
  const hasPath = paths.isAbsolute(command) || command.includes('/') || command.includes('\\')
  if (hasPath) {
    const file = paths.isAbsolute(command) ? command : paths.resolve(root, command)
    return extensions.map((extension) => file + extension)
  }

  return (env.PATH || '')
    .split(separator)
    .map((directory) => (directory && paths.isAbsolute(directory) ? directory : paths.resolve(root, directory || '.')))
    .flatMap((directory) => extensions.map((extension) => paths.join(directory, command + extension)))
}

export async function resolveProviderCommand(command, root, env = process.env, platform = process.platform) {
  if (!Array.isArray(command) || typeof command[0] !== 'string' || !command[0].trim()) return null
  const accessMode = platform === 'win32' ? constants.F_OK : constants.X_OK
  for (const candidate of commandCandidates(command[0], root, env, platform)) {
    try {
      await access(candidate, accessMode)
      if ((await stat(candidate)).isFile()) return candidate
    } catch {
      // A PATH candidate that cannot be inspected is unavailable locally.
    }
  }
  return null
}

function result({ root, configState, validation, finalChecks, provider, browser, exitCode }) {
  return { root, configState, validation, finalChecks, provider, browser, exitCode,
    execution: { status: 'unverified' } }
}

export async function diagnoseProject(path, { env = process.env, platform = process.platform, goal = '' } = {}) {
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
  const ready = validation.passed && finalChecks.status === 'configured' && provider.status === 'available' && (!browserRequired || browserCoverage.configured)
  return result({
    root,
    configState: 'found',
    validation,
    finalChecks,
    provider,
    browser,
    exitCode: ready ? 0 : 1,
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
    `Configuration: ${configText}`,
    `Config validation: ${validation}`,
    `Mandatory final checks: ${finalChecks}`,
    `Provider: ${providerName}`,
    `Provider command: ${providerCommand}`,
    ...browserLines,
    'Provider authorization and model availability: NOT CHECKED (local-only diagnostic)',
    'Execution: UNVERIFIED (candidate workspace, sandbox, provider and gates)',
    `Overall status: ${ready ? 'CONFIGURED' : diagnosis.exitCode === 2 ? 'ERROR' : 'NEEDS ATTENTION'}`,
    `Exit code: ${diagnosis.exitCode}`,
  ].join('\n')
}
