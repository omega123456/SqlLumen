const COUNT_MATCHERS = new Set(['toHaveLength', 'toHaveBeenCalledTimes', 'toBeCalledTimes'])
const LENGTH_SUBJECT_MATCHERS = new Set([
  'toBeGreaterThan',
  'toBeGreaterThanOrEqual',
  'toBeLessThan',
  'toBeLessThanOrEqual',
  'toBe',
  'toEqual',
  'toStrictEqual',
])
const EXPECT_FUNCTION_NAME = 'expect'
const LENGTH_PROPERTY_NAME = 'length'

const MESSAGES = {
  countMatcher:
    'Assert the full value with toEqual, toHaveBeenCalledExactlyOnceWith or mock.calls instead of only its count ({{matcher}})',
  lengthSubject: 'Assert the full value with toEqual instead of checking its .length ({{matcher}})',
}

function matcherName(callExpression) {
  const callee = callExpression.callee
  if (callee.type !== 'MemberExpression') {
    return null
  }
  if (callee.property.type !== 'Identifier') {
    return null
  }
  return callee.property.name
}

function rootIdentifierName(node) {
  if (node.type === 'Identifier') {
    return node.name
  }
  if (node.type === 'MemberExpression') {
    return rootIdentifierName(node.object)
  }
  return null
}

function isExpectCall(node) {
  return node.type === 'CallExpression' && rootIdentifierName(node.callee) === EXPECT_FUNCTION_NAME
}

function expectCallBefore(matcherCallee) {
  let chainLink = matcherCallee.object
  while (chainLink.type === 'MemberExpression') {
    chainLink = chainLink.object
  }
  if (!isExpectCall(chainLink)) {
    return null
  }
  return chainLink
}

function withoutOptionalChain(node) {
  if (node.type === 'ChainExpression') {
    return node.expression
  }
  return node
}

function isLengthMember(node) {
  const member = withoutOptionalChain(node)
  if (member.type !== 'MemberExpression') {
    return false
  }
  return !member.computed && member.property.name === LENGTH_PROPERTY_NAME
}

function hasLengthSubject(matcherCall) {
  const expectCall = expectCallBefore(matcherCall.callee)
  if (!expectCall) {
    return false
  }
  const subject = expectCall.arguments[0]
  return subject !== undefined && isLengthMember(subject)
}

function checkMatcherCall(context, matcherCall) {
  const matcher = matcherName(matcherCall)
  if (COUNT_MATCHERS.has(matcher)) {
    context.report({ node: matcherCall, messageId: 'countMatcher', data: { matcher } })
    return
  }
  if (!LENGTH_SUBJECT_MATCHERS.has(matcher)) {
    return
  }
  if (!hasLengthSubject(matcherCall)) {
    return
  }
  context.report({ node: matcherCall, messageId: 'lengthSubject', data: { matcher } })
}

export const noCountOnlyAssertionsRule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Forbid assertions that check only a count or a .length; assert the full value instead',
    },
    schema: [],
    messages: MESSAGES,
  },
  create(context) {
    return {
      CallExpression: (callExpression) => checkMatcherCall(context, callExpression),
    }
  },
}

export const noCountOnlyAssertionsRulesPlugin = {
  rules: { 'no-count-only-assertions': noCountOnlyAssertionsRule },
}
