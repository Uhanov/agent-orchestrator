import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diagnoseProject, formatDoctorReport, resolveProviderCommand } from '../src/doctor.mjs'
import { git } from '../src/process.mjs'
import { DEFAULT_CONFIG } from '../src/project.mjs'
import { REQUIRED_CAPABILITIES } from '../src/providers.mjs'

const temporaryRoot = await mkdtemp(join(tmpdir(), 'autodev-doctor-test-'))
const cliPath = fileURLToPath(new URL('../src/cli.mjs', import.meta.url))
test.after(async () => rm(temporaryRoot, { recursive: true, force: true }))

async function project() {
  const root = await mkdtemp(join(temporaryRoot, 'project-'))
  const initialized = spawnSync('git', ['init', '-q'], { cwd: root, encoding: 'utf8' })
  assert.equal(initialized.status, 0, initialized.stderr)
  return root
}

function validConfig(marker) {
  const config = structuredClone(DEFAULT_CONFIG)
  const markerScript = `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`
  config.codex.command = [process.execPath, '-e', markerScript]
  config.checks.final = [[process.execPath, '-e', markerScript]]
  return config
}

async function writeConfig(root, config) {
  const directory = join(root, '.autodev')
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'config.json'), JSON.stringify(config, null, 2))
}

function runDoctor(root) {
  return spawnSync(process.execPath, [cliPath, 'doctor'], {
    cwd: root,
    encoding: 'utf8',
  })
}

test('doctor distinguishes configuration from execution without running provider or final-check commands', async () => {
  const root = await project()
  const marker = join(root, 'must-not-be-created')
  const config = validConfig(marker)
  await writeConfig(root, config)
  await git(root,'add','.autodev/config.json')
  await git(root,'-c','user.name=Test','-c','user.email=test@example.invalid','commit','-m','test config')
  const configBefore = await readFile(join(root, '.autodev', 'config.json'), 'utf8')

  const result = runDoctor(root)

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Configuration: FOUND/)
  assert.match(result.stdout, /Config validation: PASS/)
  assert.match(result.stdout, /Mandatory final checks: CONFIGURED \(1 command\)/)
  assert.match(result.stdout, /Provider: Codex CLI/)
  assert.match(result.stdout, /Provider command: AVAILABLE/)
  assert.match(result.stdout, /authorization and model availability: NOT CHECKED/)
  assert.match(result.stdout, /Overall status: CONFIGURED/)
  assert.match(result.stdout, /Workspace: ACCESSIBLE/)
  assert.match(result.stdout, /Execution: UNVERIFIED/)
  assert.doesNotMatch(result.stdout, /Overall status: READY/)
  await assert.rejects(readFile(marker), { code: 'ENOENT' })
  assert.equal(await readFile(join(root, '.autodev', 'config.json'), 'utf8'), configBefore)
})

test('doctor reports missing config without creating project files', async () => {
  const root = await project()

  const result = runDoctor(root)

  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /Configuration: NOT FOUND/)
  assert.match(result.stdout, /Config validation: NOT RUN/)
  assert.match(result.stdout, /Mandatory final checks: NOT CONFIGURED/)
  assert.match(result.stdout, /Provider command: NOT CHECKED/)
  assert.match(result.stdout, /Overall status: NEEDS ATTENTION/)
  await assert.rejects(readFile(join(root, '.autodev', 'config.json')), { code: 'ENOENT' })
})

test('doctor reports an invalid config and missing mandatory final check', async () => {
  const root = await project()
  const config = validConfig(join(root, 'must-not-be-created'))
  config.checks.final = []
  await writeConfig(root, config)

  const result = runDoctor(root)

  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /Config validation: FAIL/)
  assert.match(result.stdout, /Mandatory final checks: NOT CONFIGURED/)
  assert.match(result.stdout, /Provider command: AVAILABLE/)
  assert.match(result.stdout, /Overall status: NEEDS ATTENTION/)
})

test('doctor reports a configured provider command that is not available locally', async () => {
  const root = await project()
  const config = validConfig(join(root, 'must-not-be-created'))
  config.provider = {
    kind: 'json-cli',
    command: [`autodev-doctor-missing-provider-${process.pid}`],
    trustedAdapter: true,
    capabilities: [...REQUIRED_CAPABILITIES],
  }
  await writeConfig(root, config)

  const result = runDoctor(root)

  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /Config validation: PASS/)
  assert.match(result.stdout, /Provider: JSON CLI adapter/)
  assert.match(result.stdout, /Provider command: UNAVAILABLE/)
  assert.match(result.stdout, /Overall status: NEEDS ATTENTION/)
})

test('provider command lookup resolves relative PATH entries from the target project', async () => {
  const root = await project()
  const relativeNodeDirectory = relative(root, dirname(process.execPath))
  const resolved = await resolveProviderCommand([basename(process.execPath)], root, {
    PATH: relativeNodeDirectory,
    PATHEXT: process.env.PATHEXT,
  })

  assert.ok(resolved)
  assert.equal(await realpath(resolved), await realpath(process.execPath))
})

test('doctor preflight identifies a missing UI browser gate before any project command runs', async () => {
  const root = await project()
  const config = validConfig(join(root, 'must-not-be-created'))
  await writeConfig(root, config)
  await writeFile(join(root, 'package.json'), JSON.stringify({ devDependencies: { '@playwright/test': '1.0.0' } }))
  await writeFile(join(root, 'playwright.config.ts'), `export default { projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { browserName: 'webkit', viewport: { width: 390, height: 844 } } }
  ], webServer: { command: 'vite --host 127.0.0.1 --port 4173', url: 'http://127.0.0.1:4173' } };`)
  await mkdir(join(root, 'tests'), { recursive: true })
  await writeFile(join(root, 'tests', 'home.spec.ts'), "import { test } from '@playwright/test';\ntest('home',async({page})=>page.goto('/'));" )
  const configBefore = await readFile(join(root, '.autodev', 'config.json'), 'utf8')

  const result = await diagnoseProject(root, { goal: 'Check the responsive UI on desktop and mobile' })

  assert.equal(result.exitCode, 1)
  assert.equal(result.browser.status, 'missing-required-gate')
  assert.match(formatDoctorReport(result), /Browser QA: MISSING REQUIRED GATE/)
  assert.match(formatDoctorReport(result), /autodev setup --preview/)
  assert.equal(await readFile(join(root, '.autodev', 'config.json'), 'utf8'), configBefore)
})
