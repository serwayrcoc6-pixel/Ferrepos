import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FILE = 'src/version.json'
const MARK = '# ferrepos-version-hook'
const CODE = /^(src\/|public\/|scripts\/|supabase\/|server\/|functions\/|api\/|electron\/|\.github\/|index\.html$|vite\.config\.ts$|package\.json$|tsconfig.*\.json$)/

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

function parse(text) {
  const value = Number(JSON.parse(text).version)
  if (!Number.isInteger(value) || value < 1) throw new Error(`${FILE} no tiene una versión válida.`)
  return value
}

function current() {
  return parse(readFileSync(join(root, FILE), 'utf8'))
}

function write(version) {
  writeFileSync(join(root, FILE), `{ "version": ${version} }\n`)
  const pkgPath = join(root, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  pkg.version = `0.1.${version}`
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)
  console.log(`Versión ${String(version).padStart(4, '0')}`)
}

function committed() {
  try {
    return parse(git('show', `HEAD:${FILE}`))
  } catch {
    return 0
  }
}

function bumpOnce() {
  const base = committed()
  const now = current()
  if (now > base) return false
  write(Math.max(now, base) + 1)
  return true
}

function preCommit() {
  const staged = git('diff', '--cached', '--name-only').split('\n').filter(Boolean)
  if (!staged.some((file) => file !== FILE && CODE.test(file))) return
  bumpOnce()
  git('add', FILE)
}

function install() {
  let dir
  try {
    dir = resolve(root, git('rev-parse', '--git-common-dir'), 'hooks')
  } catch {
    return
  }
  const hook = join(dir, 'pre-commit')
  if (existsSync(hook) && !readFileSync(hook, 'utf8').includes(MARK)) {
    console.warn('Ya existe un hook pre-commit. Agrega "node scripts/version.mjs pre-commit" para subir la versión automáticamente.')
    return
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(hook, `#!/bin/sh\n${MARK}\n[ -f scripts/version.mjs ] && node scripts/version.mjs pre-commit\nexit 0\n`)
  chmodSync(hook, 0o755)
}

const command = process.argv[2]
if (command === 'bump') {
  if (!bumpOnce()) console.log(`Versión ${String(current()).padStart(4, '0')} ya incrementada para este cambio.`)
} else if (command === 'pre-commit') preCommit()
else if (command === 'install') install()
else {
  console.error('Uso: node scripts/version.mjs bump|pre-commit|install')
  process.exit(1)
}
