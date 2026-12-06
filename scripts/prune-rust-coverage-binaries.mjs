import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'

const COVERAGE_DEPS_DIRECTORY = path.join('src-tauri', 'target', 'llvm-cov-target', 'debug', 'deps')
const TEST_BINARY_PREFIX = 'integration-'

function listExecutables(depsDirectory) {
  return readdirSync(depsDirectory)
    .filter((name) => !name.includes('.'))
    .map((name) => path.join(depsDirectory, name))
    .filter((candidate) => statSync(candidate).isFile())
}

function findNewestTestBinary(executables) {
  return executables
    .filter((candidate) => path.basename(candidate).startsWith(TEST_BINARY_PREFIX))
    .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0]
}

function pruneForeignCoverageBinaries(depsDirectory) {
  if (!existsSync(depsDirectory)) {
    return
  }

  const executables = listExecutables(depsDirectory)
  const newestTestBinary = findNewestTestBinary(executables)
  const foreignBinaries = executables.filter((candidate) => candidate !== newestTestBinary)

  for (const foreignBinary of foreignBinaries) {
    rmSync(foreignBinary, { force: true })
  }
}

pruneForeignCoverageBinaries(COVERAGE_DEPS_DIRECTORY)
