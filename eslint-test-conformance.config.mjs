import projectConfig, { TEST_CODE_FILES, TEST_CONFORMANCE_RULE_SCOPES } from './eslint.config.js'

function onEveryTestFile(ruleScope) {
  return { ...ruleScope, files: TEST_CODE_FILES }
}

export default [...projectConfig, ...TEST_CONFORMANCE_RULE_SCOPES.map(onEveryTestFile)]
