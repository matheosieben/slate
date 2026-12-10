#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const env = { ...process.env }
if (process.platform === 'darwin' && !env.CHROME_PATH) {
  const apps = ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Google Chrome Canary']
  const installed = apps.some(name => ['/Applications', join(homedir(), 'Applications')].some(dir =>
    existsSync(join(dir, name + '.app/Contents/MacOS', name))))
  const bins = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']
  const cache = env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), 'Library/Caches/ms-playwright')
  const systemBin = bins.flatMap(bin => ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin'].map(dir => join(dir, bin))).find(existsSync)
  if (systemBin && !installed) env.CHROME_PATH = systemBin
  if (!installed && !systemBin && existsSync(cache)) {
    const builds = readdirSync(cache).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).reverse()
    const paths = (kind, file) => builds.filter(dir => dir.startsWith(kind + '-'))
      .flatMap(dir => ['mac-arm64', 'mac-x64', 'mac'].map(arch => join(cache, dir, file(arch))))
    const browsers = paths('chromium', arch => 'chrome-' + arch + '/Chromium.app/Contents/MacOS/Chromium')
    const shells = paths('chromium_headless_shell', arch => 'chrome-headless-shell-' + arch + '/chrome-headless-shell')
    const executable = [...browsers, ...shells].find(existsSync)
    if (executable) env.CHROME_PATH = executable
  }
}
const script = fileURLToPath(new URL('../vendor/extract-taste/measure.mjs', import.meta.url))
const permissions = env.SLATE_TASTE_CHECK_DIR
  ? [(process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission'), '--allow-fs-read=*', '--allow-fs-write=' + env.SLATE_TASTE_CHECK_DIR, '--allow-child-process']
  : []
const child = spawn(process.execPath, [...permissions, script, ...process.argv.slice(2)], { env, stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('error', error => { console.error(error.message); process.exitCode = 1 })
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1) })
