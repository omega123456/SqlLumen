import { builtinRules } from 'eslint/use-at-your-own-risk'

const coreFunctionLengthRule = builtinRules.get('max-lines-per-function')
const DESCRIBE_FUNCTION_NAME = 'describe'

const CALLEE_NAME_READERS = {
  Identifier: (callee) => [callee.name],
  MemberExpression: (callee) => [...calleeNames(callee.object), ...calleeNames(callee.property)],
  CallExpression: (callee) => calleeNames(callee.callee),
  TaggedTemplateExpression: (callee) => calleeNames(callee.tag),
}

function calleeNames(callee) {
  const readNames = CALLEE_NAME_READERS[callee.type]
  if (!readNames) {
    return []
  }
  return readNames(callee)
}

function isCallArgument(functionNode) {
  const parent = functionNode.parent
  return parent.type === 'CallExpression' && parent.arguments.includes(functionNode)
}

function isDescribeCallback(functionNode) {
  if (!isCallArgument(functionNode)) {
    return false
  }
  return calleeNames(functionNode.parent.callee).includes(DESCRIBE_FUNCTION_NAME)
}

function skippingDescribeCallbacks(checkFunctionLength) {
  return (functionNode) => {
    if (isDescribeCallback(functionNode)) {
      return
    }
    checkFunctionLength(functionNode)
  }
}

function withoutDescribeCallbacks(coreListeners) {
  const listenerEntries = Object.entries(coreListeners).map(([selector, listener]) => [
    selector,
    skippingDescribeCallbacks(listener),
  ])
  return Object.fromEntries(listenerEntries)
}

export const testFunctionLengthRule = {
  meta: {
    ...coreFunctionLengthRule.meta,
    docs: {
      description:
        'Enforce max-lines-per-function on test bodies, hooks and helpers, but not on describe callbacks',
    },
  },
  create(context) {
    return withoutDescribeCallbacks(coreFunctionLengthRule.create(context))
  },
}

export const testFunctionLengthRulesPlugin = {
  rules: { 'test-function-length': testFunctionLengthRule },
}
