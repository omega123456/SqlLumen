import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

const COVERAGE_REPORT_ARGS = ['llvm-cov', 'report']
const IGNORED_COVERAGE_PATHS = [
  'src-tauri.*src.*credentials\\.rs',
  'src-tauri.*src.*main\\.rs',
  'src-tauri.*tests.*common',
  'cargo.*registry',
  'src-tauri.*src.*commands.export\\.rs',
  'src-tauri.*src.*export.xlsx_writer\\.rs',
  'src-tauri.*src.*mysql.query_log\\.rs',
  'src-tauri.*src.*commands.sql_dump\\.rs',
  'src-tauri.*src.*commands.copy_to_host\\.rs',
  'src-tauri.*src.*export.sql_import\\.rs',
  'src-tauri.*src.*commands.ai_memory\\.rs',
  'src-tauri.*src.*ai_memory.search\\.rs',
  'src-tauri.*src.*ai_memory.reembed\\.rs',
]
const IGNORE_FILENAME_REGEX = IGNORED_COVERAGE_PATHS.join('|')

function readCommand(command, args) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()
}

function tryReadCommand(command, args) {
  try {
    return readCommand(command, args)
  } catch {
    return null
  }
}

function findLlvmToolsDirectory(env) {
  const rustupHome =
    env.RUSTUP_HOME ?? tryReadCommand('rustup', ['show', 'home']) ?? path.join(env.HOME ?? '', '.rustup')
  const toolchain = tryReadCommand('rustup', ['show', 'active-toolchain'])?.split(/\s+/)[0]
  const hostLine = tryReadCommand('rustc', ['-vV'])
    ?.split('\n')
    .find((line) => line.startsWith('host: '))
  const host = hostLine?.replace('host: ', '').trim()

  if (!toolchain || !host) {
    return null
  }

  return path.join(rustupHome, 'toolchains', toolchain, 'lib', 'rustlib', host, 'bin')
}

function withLlvmTools(env) {
  if (env.LLVM_COV && env.LLVM_PROFDATA) {
    return env
  }

  const llvmToolsDirectory = findLlvmToolsDirectory(env)
  if (!llvmToolsDirectory) {
    return env
  }

  const llvmCov = path.join(llvmToolsDirectory, 'llvm-cov')
  const llvmProfdata = path.join(llvmToolsDirectory, 'llvm-profdata')
  if (!existsSync(llvmCov) || !existsSync(llvmProfdata)) {
    return env
  }

  return {
    ...env,
    LLVM_COV: env.LLVM_COV ?? llvmCov,
    LLVM_PROFDATA: env.LLVM_PROFDATA ?? llvmProfdata,
  }
}

function isCoverageReport(cargoArgs) {
  return COVERAGE_REPORT_ARGS.every((argument, position) => cargoArgs[position] === argument)
}

function withCoverageFilter(cargoArgs) {
  if (!isCoverageReport(cargoArgs)) {
    return cargoArgs
  }
  return [...cargoArgs, '--ignore-filename-regex', IGNORE_FILENAME_REGEX]
}

function cargoLauncher() {
  const hasRustup = Boolean(tryReadCommand('rustup', ['--version']))
  if (hasRustup) {
    return { command: 'rustup', leadingArgs: ['run', 'stable', 'cargo'] }
  }
  return { command: 'cargo', leadingArgs: [] }
}

const launcher = cargoLauncher()
const cargoArgs = withCoverageFilter(process.argv.slice(2))
const result = spawnSync(launcher.command, [...launcher.leadingArgs, ...cargoArgs], {
  env: withLlvmTools({ ...process.env }),
  stdio: 'inherit',
})

process.exit(result.status ?? 1)
