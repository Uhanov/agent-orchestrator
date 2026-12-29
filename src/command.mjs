import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { delimiter, extname, posix, win32 } from 'node:path'

export function providerCommand(config) {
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
