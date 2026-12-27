import { constants } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import { delimiter, extname, join, posix, resolve, win32 } from 'node:path'
import { projectRoot, validateConfig } from './project.mjs'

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

function result({ root, configState, validation, finalChecks, provider, exitCode }) {
  return { root, configState, validation, finalChecks, provider, exitCode }
}

export async function diagnoseProject(path, { env = process.env, platform = process.platform } = {}) {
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
      exitCode: 2,
    })
  }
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
        exitCode: 1,
      })
    }
    return result({
      root,
      configState: 'unreadable',
      validation: { passed: false, message: error instanceof Error ? error.message : String(error) },
      finalChecks: { status: 'unknown', count: 0 },
      provider: { name: null, status: 'not-checked', path: null },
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
  const ready = validation.passed && finalChecks.status === 'configured' && provider.status === 'available'
  return result({
    root,
    configState: 'found',
    validation,
    finalChecks,
    provider,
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
  return [
    'Agent Orchestrator Doctor',
    `Project: ${diagnosis.root}`,
    `Configuration: ${configText}`,
    `Config validation: ${validation}`,
    `Mandatory final checks: ${finalChecks}`,
    `Provider: ${providerName}`,
    `Provider command: ${providerCommand}`,
    'Provider authorization and model availability: NOT CHECKED (local-only diagnostic)',
    `Overall status: ${ready ? 'READY' : diagnosis.exitCode === 2 ? 'ERROR' : 'NEEDS ATTENTION'}`,
    `Exit code: ${diagnosis.exitCode}`,
  ].join('\n')
}
