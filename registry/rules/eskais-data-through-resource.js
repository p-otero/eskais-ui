const APP_SDK = "@eskais/app-sdk"
const APP_SDK_SKILL = [".agents", "skills", "eskais-app-sdk"]
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]
const ROUTE_HANDLER = /(?:^|[\\/])(?:app|pages)[\\/]api[\\/]/
const API_PATH = /^\/api(?:[/?#]|$)/
const EFFECTS = new Set(["useEffect", "useLayoutEffect"])
const STATE_HOOKS = new Set(["useState", "useReducer"])
const DATA_CLIENT_FACTORY = "createDataClient"
const FETCH_HOSTS = new Set(["window", "globalThis", "self"])

function calleeName(callee) {
  if (callee.type === "Identifier") return callee.name
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") {
    return callee.property.name
  }
  return undefined
}

function isFetch(callee) {
  if (callee.type === "Identifier") return callee.name === "fetch"
  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    FETCH_HOSTS.has(callee.object.name) &&
    callee.property.type === "Identifier" &&
    callee.property.name === "fetch"
  )
}

function quasiText(quasi) {
  return quasi.value.cooked ?? quasi.value.raw
}

function apiPathOf(node) {
  if (node?.type === "Literal" && typeof node.value === "string")
    return API_PATH.test(node.value) ? node.value : undefined
  if (node?.type !== "TemplateLiteral") return undefined
  const [first, second] = node.quasis
  const head = first === undefined ? "" : quasiText(first)
  if (API_PATH.test(head)) return head
  if (head === "" && second !== undefined && API_PATH.test(quasiText(second))) return quasiText(second)
  return undefined
}

function resourceKeyOf(path) {
  const segment = path.replace(API_PATH, "").split(/[/?#]/)[0] ?? ""
  return /^[a-z][\w-]*$/i.test(segment) ? segment : "records"
}

function children(node) {
  const found = []
  for (const key of Object.keys(node)) {
    if (key === "parent" || key === "loc" || key === "range") continue
    const value = node[key]
    if (Array.isArray(value)) {
      for (const item of value) if (item !== null && typeof item?.type === "string") found.push(item)
    } else if (value !== null && typeof value === "object" && typeof value.type === "string") {
      found.push(value)
    }
  }
  return found
}

function someNode(root, test) {
  const stack = [root]
  while (stack.length > 0) {
    const node = stack.pop()
    if (test(node)) return true
    stack.push(...children(node))
  }
  return false
}

function insideFunctionNamed(node, name) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "FunctionDeclaration" && parent.id?.name === name) return true
    if (
      (parent.type === "ArrowFunctionExpression" || parent.type === "FunctionExpression") &&
      parent.parent?.type === "VariableDeclarator" &&
      parent.parent.id.type === "Identifier" &&
      parent.parent.id.name === name
    ) {
      return true
    }
  }
  return false
}

function hasProperty(node, name) {
  return (
    node?.type === "ObjectExpression" &&
    node.properties.some(
      (property) =>
        property.type === "Property" &&
        !property.computed &&
        property.key.type === "Identifier" &&
        property.key.name === name,
    )
  )
}

function isServiceList(node) {
  return (
    node.callee.type === "MemberExpression" &&
    calleeName(node.callee) === "list" &&
    (hasProperty(node.arguments[0], "position") || hasProperty(node.arguments[1], "signal"))
  )
}

function insideServerComponent(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.async !== true || parent.body === undefined) continue
    if (someNode(parent.body, (child) => child.type === "JSXElement" || child.type === "JSXFragment")) return true
  }
  return false
}

function isClientModule(program) {
  return program.body.some(
    (statement) =>
      statement.type === "ExpressionStatement" &&
      statement.expression.type === "Literal" &&
      statement.expression.value === "use client",
  )
}

function importsAppSdkDefinitions(program) {
  return program.body.some(
    (statement) =>
      statement.type === "ImportDeclaration" && statement.importKind !== "type" && statement.source.value === APP_SDK,
  )
}

const projectCache = new Map()

function dependsOnAppSdk(manifest) {
  return DEPENDENCY_FIELDS.some((field) => {
    const dependencies = manifest?.[field]
    return typeof dependencies === "object" && dependencies !== null && APP_SDK in dependencies
  })
}

function projectUsesAppSdk(filename) {
  if (filename === "") return false
  const fs = process.getBuiltinModule("fs")
  const path = process.getBuiltinModule("path")
  let dir = path.dirname(path.resolve(filename))
  const visited = []
  for (;;) {
    const known = projectCache.get(dir)
    if (known !== undefined) return remember(visited, known)
    visited.push(dir)
    const manifest = path.join(dir, "package.json")
    if (fs.existsSync(manifest)) {
      let parsed
      try {
        parsed = JSON.parse(fs.readFileSync(manifest, "utf8"))
      } catch {
        parsed = undefined
      }
      return remember(visited, dependsOnAppSdk(parsed) || fs.existsSync(path.join(dir, ...APP_SDK_SKILL)))
    }
    const parent = path.dirname(dir)
    if (parent === dir) return remember(visited, false)
    dir = parent
  }
}

function remember(dirs, value) {
  for (const dir of dirs) projectCache.set(dir, value)
  return value
}

const escapeHatch =
  "A call that isn't records (sign-in, an upload, a third-party API) keeps fetch with `// oxlint-disable-next-line eskais/data-through-resource -- <why>` on the line before."

const dataThroughResource = {
  meta: {
    type: "problem",
    docs: {
      description:
        "In a project with App SDK, screens read records through a resource: a hand fetch to the app's API, a QueryClient of its own or a useEffect + fetch + useState load skips the session scope, cache, permissions, error policy and refreshes.",
    },
    schema: [
      {
        type: "object",
        properties: { appSdk: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
    messages: {
      apiFetch: `fetch("{{path}}") by hand. Read these records through an App SDK resource: \`defineResource<T>()({ key: "{{key}}", schema, service: restService("/api/{{key}}") })\` (\`springService\` for Spring), rendered with \`ResourcePage\`, \`ResourceTable\` or \`useResourceList\`; on the server, \`resourcePage\` or \`navPage\` fetch the first page as the person, and \`createBackend\` serves any other server call. See the eskais-app-sdk skill, references/data-and-services.md, "Moving fetch + useState onto a resource". ${escapeHatch}`,
      serviceList: `A server component that calls a service's \`list()\` and draws the rows itself: no paging, sorting or filters in the URL, refreshes or forms unless you write them. Export \`resourcePage(resource, { render, session, signIn, services })\` (or \`navPage\`) from \`@eskais/app-sdk/next/server\` and render \`ResourceTable\` or \`ResourcePage\`: the first page still arrives as HTML, read as the person. Custom cells, a checkbox filter and the empty text are options: see the eskais-app-sdk skill, references/data-and-services.md, "A list as its spec draws it". A page that isn't a list of records keeps the call with \`// oxlint-disable-next-line eskais/data-through-resource -- <why>\` on the line before.`,
      queryClient:
        "A QueryClient of its own splits the cache from the resources and blocks. Pass `DataLayer client={createDataClient()}` (from server-data) once above the app, and read through resources (`useResourceList`, `useResource`) or `useServerQuery`.",
      effectFetch: `Records loaded with useEffect + fetch + useState. Declare an App SDK resource (\`defineResource\` with \`restService\` or \`springService\`) and read it with \`useResourceList\`, \`useResource\` or a block (\`ResourceTable\`, \`ResourcePage\`): they bring the cache, aborts, the session scope and refreshes. See the eskais-app-sdk skill, references/data-and-services.md, "Moving fetch + useState onto a resource". ${escapeHatch}`,
    },
  },
  create(context) {
    const option = context.options?.[0]?.appSdk
    const filename = context.filename ?? context.getFilename?.() ?? ""
    const active = typeof option === "boolean" ? option : projectUsesAppSdk(filename)
    if (!active) return {}
    const routeHandler = ROUTE_HANDLER.test(filename)
    const constants = new Map()
    const setters = new Set()
    let definitions = false
    let client = false

    function fetchedApiPath(argument) {
      if (argument?.type === "Identifier") return constants.get(argument.name)
      return apiPathOf(argument)
    }

    return {
      Program(node) {
        definitions = importsAppSdkDefinitions(node)
        client = isClientModule(node)
      },
      VariableDeclarator(node) {
        if (node.id.type === "Identifier") {
          const path = apiPathOf(node.init)
          if (path !== undefined) constants.set(node.id.name, path)
          return
        }
        if (node.id.type !== "ArrayPattern" || node.init?.type !== "CallExpression") return
        if (!STATE_HOOKS.has(calleeName(node.init.callee) ?? "")) return
        const setter = node.id.elements[1]
        if (setter?.type === "Identifier") setters.add(setter.name)
      },
      NewExpression(node) {
        if (calleeName(node.callee) !== "QueryClient") return
        if (insideFunctionNamed(node, DATA_CLIENT_FACTORY)) return
        context.report({ node, messageId: "queryClient" })
      },
      CallExpression(node) {
        if (isFetch(node.callee)) {
          if (routeHandler || definitions) return
          const path = fetchedApiPath(node.arguments[0])
          if (path !== undefined)
            context.report({
              node,
              messageId: "apiFetch",
              data: { path, key: resourceKeyOf(path) },
            })
          return
        }
        if (!client && isServiceList(node) && insideServerComponent(node)) {
          context.report({ node, messageId: "serviceList" })
          return
        }
        if (!EFFECTS.has(calleeName(node.callee) ?? "")) return
        const effect = node.arguments[0]
        if (effect === undefined || setters.size === 0) return
        const fetches = someNode(effect, (child) => child.type === "CallExpression" && isFetch(child.callee))
        if (!fetches) return
        const stores = someNode(effect, (child) => child.type === "Identifier" && setters.has(child.name))
        if (stores) context.report({ node, messageId: "effectFetch" })
      },
    }
  },
}

export { dataThroughResource }
