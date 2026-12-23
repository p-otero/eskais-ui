const TAG = /^(Workaround|Spec|Perf|Security|License):\s*\S/
const SUPPRESSION = /^(oxlint|eslint)-disable(-next-line|-line)?\b/
const SUPPRESSION_REASON = /\s--\s*\S/
const TS_EXPECT_ERROR = /^@ts-expect-error\b/
const TS_EXPECT_ERROR_REASON = /^@ts-expect-error\s+(--\s*)?\S/
const TOOL_DIRECTIVES = [
  /^(oxlint|eslint)-enable\b/,
  /^prettier-ignore\b/,
  /^[#@]__(PURE|NO_SIDE_EFFECTS)__/,
  /^@vite-ignore\b/,
  /^webpack[A-Z]\w*:/,
  /^@jsx(ImportSource|Runtime|Frag)?\b/,
  /^(c8|v8|istanbul) ignore\b/,
  /^\/\s*<reference\s/,
  /^@ts-check\b/,
]

const JS_FILE = /\.[cm]?jsx?$/
const JSDOC_TYPE = /^@(type|typedef|param|returns|template|import)\b/

const TYPE_MEMBERS = new Set([
  "TSPropertySignature",
  "TSMethodSignature",
  "TSIndexSignature",
  "TSCallSignatureDeclaration",
  "TSConstructSignatureDeclaration",
  "TSEnumMember",
  "PropertyDefinition",
  "MethodDefinition",
  "AccessorProperty",
  "TSAbstractPropertyDefinition",
  "TSAbstractMethodDefinition",
])

const DECLARATIONS = new Set([
  "FunctionDeclaration",
  "ClassDeclaration",
  "VariableDeclaration",
  "TSTypeAliasDeclaration",
  "TSInterfaceDeclaration",
  "TSEnumDeclaration",
  "TSModuleDeclaration",
  "TSDeclareFunction",
])

function start(node) {
  return node.range ? node.range[0] : node.start
}

function end(node) {
  return node.range ? node.range[1] : node.end
}

function keyName(property) {
  return property.key?.type === "Identifier" ? property.key.name : undefined
}

function enclosingFunction(node) {
  let current = node.parent
  while (current && !current.type.includes("Function")) current = current.parent
  return current
}

function returnedObjectBuilder(property) {
  const object = property.parent
  if (object?.type !== "ObjectExpression") return undefined
  const holder = object.parent
  if (holder?.type === "ArrowFunctionExpression" && holder.body === object) return holder
  if (holder?.type === "ReturnStatement") return enclosingFunction(holder)
  if (holder?.type === "VariableDeclarator" && holder.id?.name === "api") return enclosingFunction(holder)
  return undefined
}

function isPrimitiveApiBuilder(builder) {
  return builder?.parent?.type === "Property" && keyName(builder.parent) === "api"
}

function topLevelFunctionName(builder) {
  if (builder?.type === "FunctionDeclaration" && builder.parent?.type !== "ExportDefaultDeclaration")
    return builder.parent?.type === "Program" || builder.parent?.type === "ExportNamedDeclaration"
      ? builder.id?.name
      : undefined
  const declarator = builder?.parent
  if (declarator?.type !== "VariableDeclarator" || declarator.id?.type !== "Identifier") return undefined
  const declaration = declarator.parent?.parent
  return declaration?.type === "Program" || declaration?.type === "ExportNamedDeclaration"
    ? declarator.id.name
    : undefined
}

function commentText(comment) {
  if (comment.type === "Line") return comment.value.trim()
  return comment.value
    .replace(/^\*/, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\*?\s?/, "").trim())
    .filter(Boolean)
    .join(" ")
}

function declaredNames(declaration) {
  if (declaration.type === "VariableDeclaration")
    return declaration.declarations.flatMap((declarator) =>
      declarator.id.type === "Identifier" ? [declarator.id.name] : [],
    )
  return declaration.id?.type === "Identifier" ? [declaration.id.name] : []
}

function directiveVerdict(text) {
  if (SUPPRESSION.test(text))
    return SUPPRESSION_REASON.test(text) ? "allowed" : "A suppression says why: `-- <reason>` after the rule."
  if (TS_EXPECT_ERROR.test(text))
    return TS_EXPECT_ERROR_REASON.test(text) ? "allowed" : "`@ts-expect-error` says why: `-- <reason>`."
  if (TOOL_DIRECTIVES.some((directive) => directive.test(text))) return "allowed"
  return undefined
}

function isLicense(comment) {
  return comment.type === "Block" && (comment.value.startsWith("!") || comment.value.includes("@license"))
}

function isJsdoc(comment) {
  return comment.type === "Block" && comment.value.startsWith("*") && !comment.value.startsWith("**")
}

function nextCodeOffset(text, comments, index) {
  let offset = end(comments[index])
  let next = index + 1
  for (;;) {
    while (offset < text.length && /\s/.test(text[offset])) offset++
    if (next < comments.length && start(comments[next]) === offset) {
      offset = end(comments[next])
      next++
    } else {
      return offset
    }
  }
}

function continuesPrevious(text, previous, comment) {
  if (!previous || previous.type !== "Line" || comment.type !== "Line") return false
  if (comment.loc.start.line !== previous.loc.end.line + 1) return false
  if (text.slice(end(previous), start(comment)).trim() !== "") return false
  const lineStart = text.lastIndexOf("\n", start(previous)) + 1
  return text.slice(lineStart, start(previous)).trim() === ""
}

export default {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Code describes itself. A comment says only what code can't, tagged Workaround:, Spec:, Perf: or Security:, or License: for a third-party notice.",
    },
  },
  create(context) {
    const documented = new Set()
    const declarations = []
    const exported = new Set()
    const factoryMembers = []

    const visitTypeMember = (node) => documented.add(start(node))

    return {
      ...Object.fromEntries([...TYPE_MEMBERS].map((type) => [type, visitTypeMember])),
      Property(node) {
        const builder = returnedObjectBuilder(node)
        if (!builder) return
        const heldByApiVariable = node.parent.parent?.type === "VariableDeclarator"
        if (isPrimitiveApiBuilder(builder)) documented.add(start(node))
        else if (
          !heldByApiVariable &&
          (builder.type !== "ArrowFunctionExpression" || builder.parent?.type === "VariableDeclarator")
        ) {
          const name = topLevelFunctionName(builder)
          if (name) factoryMembers.push({ name, start: start(node) })
        }
      },
      Program(program) {
        for (const statement of program.body) {
          if (statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration") {
            documented.add(start(statement))
            if (statement.type === "ExportNamedDeclaration" && statement.declaration)
              for (const name of declaredNames(statement.declaration)) exported.add(name)
            if (statement.type === "ExportNamedDeclaration")
              for (const specifier of statement.specifiers ?? [])
                if (specifier.local?.type === "Identifier") exported.add(specifier.local.name)
            if (statement.type === "ExportDefaultDeclaration" && statement.declaration.type === "Identifier")
              exported.add(statement.declaration.name)
          } else if (DECLARATIONS.has(statement.type)) {
            declarations.push(statement)
          }
        }
      },
      "Program:exit"() {
        for (const member of factoryMembers) if (exported.has(member.name)) documented.add(member.start)
        for (const declaration of declarations)
          if (declaredNames(declaration).some((name) => exported.has(name))) documented.add(start(declaration))

        const { sourceCode } = context
        const text = sourceCode.text
        const comments = sourceCode.getAllComments().filter((comment) => !text.startsWith("#!", start(comment)))
        let headVerdict = "allowed"
        comments.forEach((comment, index) => {
          if (continuesPrevious(text, comments[index - 1], comment)) {
            if (headVerdict !== "allowed") return
            const continuation = directiveVerdict(comment.value.trim())
            if (continuation && continuation !== "allowed") report(comment, continuation)
            return
          }
          headVerdict = verdict(comment, index)
          if (headVerdict !== "allowed") report(comment, headVerdict)
        })

        function verdict(comment, index) {
          const commentBody = commentText(comment)
          if (TAG.test(commentBody)) return "allowed"
          const directive = directiveVerdict(commentBody)
          if (directive) return directive
          if (isLicense(comment)) return "allowed"
          if (isJsdoc(comment)) {
            if (JSDOC_TYPE.test(commentBody) && JS_FILE.test(context.filename)) return "allowed"
            if (documented.has(nextCodeOffset(text, comments, index))) return "allowed"
            return "JSDoc belongs on an exported declaration, a type member, or a member of the object a primitive's `api` or an exported factory returns, and only for a contract its name and type can't state. Rename or extract instead."
          }
          return "Make the code say it (rename, extract a named function, constant or boolean) and delete the comment. Keep one only for what code can't express, starting with Workaround:, Spec:, Perf: or Security: (License: for a third-party notice)."
        }

        function report(comment, message) {
          context.report({ loc: comment.loc, message })
        }
      },
    }
  },
}
