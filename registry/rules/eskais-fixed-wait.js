const TIMERS_PROMISES = /^(?:node:)?timers\/promises$/
const NETWORK_IDLE = /^networkidle[02]?$/
const GLOBALS = new Set(["window", "globalThis", "self"])

function isSetTimeout(callee) {
  if (callee.type === "Identifier") return callee.name === "setTimeout"
  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.name === "setTimeout" &&
    callee.object.type === "Identifier" &&
    GLOBALS.has(callee.object.name)
  )
}

function onlyExpression(body) {
  if (body.type !== "BlockStatement") return body
  const [statement, ...rest] = body.body
  return rest.length === 0 && statement?.type === "ExpressionStatement" ? statement.expression : null
}

function isFunction(node) {
  return node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression"
}

function settles(callback, resolve) {
  if (callback?.type === "Identifier") return callback.name === resolve
  if (!isFunction(callback)) return false
  const call = onlyExpression(callback.body)
  return call?.type === "CallExpression" && call.callee.type === "Identifier" && call.callee.name === resolve
}

// Spec: a missing or zero delay yields to the event loop: it waits for the queued work, not for a time.
function waitsATime(delay) {
  return delay !== undefined && !(delay.type === "Literal" && delay.value === 0)
}

function isSleep(node) {
  if (node.callee.type !== "Identifier" || node.callee.name !== "Promise") return false
  const [executor] = node.arguments
  if (!isFunction(executor) || executor.params[0]?.type !== "Identifier") return false
  const call = onlyExpression(executor.body)
  if (call?.type !== "CallExpression" || !isSetTimeout(call.callee)) return false
  return settles(call.arguments[0], executor.params[0].name) && waitsATime(call.arguments[1])
}

const noFixedWait = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A browser test waits for what the page does, not for a time: no waitForTimeout, no networkidle, no promise that only resolves after a timeout.",
    },
    messages: {
      timeout:
        "waitForTimeout waits a fixed time: too long on a fast machine, too short on a slow one. Wait for what the step needs: a locator (expect(locator).toBeVisible(), locator.waitFor()), a state (page.waitForFunction), a part that has finished opening or closing (no [data-starting-style] or [data-ending-style]), or a clock the test moves (page.clock). For a wait that asserts nothing happens, disable this rule on the line before with the reason.",
      networkIdle:
        '"{{value}}" waits until the network has been quiet for half a second, and never ends on a page that keeps a stream open. Wait for the element or the response the step needs.',
      sleep:
        "A promise that only resolves after a timeout is a fixed wait. Wait for what the step needs, as for waitForTimeout; for a delay the test is about (a slow response), disable this rule on the line before with the reason.",
    },
  },
  create(context) {
    const sleeps = new Set()
    return {
      ImportDeclaration(node) {
        if (!TIMERS_PROMISES.test(node.source.value)) return
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier" && specifier.imported.name === "setTimeout")
            sleeps.add(specifier.local.name)
        }
      },
      CallExpression(node) {
        const { callee } = node
        if (callee.type === "MemberExpression" && !callee.computed && callee.property.name === "waitForTimeout")
          context.report({ node, messageId: "timeout" })
        else if (callee.type === "Identifier" && sleeps.has(callee.name)) context.report({ node, messageId: "sleep" })
      },
      NewExpression(node) {
        if (isSleep(node)) context.report({ node, messageId: "sleep" })
      },
      Literal(node) {
        if (typeof node.value === "string" && NETWORK_IDLE.test(node.value))
          context.report({ node, messageId: "networkIdle", data: { value: node.value } })
      },
    }
  },
}

export { noFixedWait }
