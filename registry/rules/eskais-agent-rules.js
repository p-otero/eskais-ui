import { attribute, elementName, literalChildren, literalValue } from "./eskais-action-rules.js"

const BARE = {
  button: "Button",
  input: "Input",
  select: "Select",
  textarea: "Textarea",
}
const INPUT_COMPONENTS = {
  checkbox: "Checkbox",
  radio: "RadioGroup",
  range: "Slider",
  search: "SearchField",
  number: "NumberField",
  file: "FileUpload",
  color: "ColorPicker",
  date: "DatePicker",
}
const PASS_THROUGH = new Set([
  "ParenthesizedExpression",
  "ConditionalExpression",
  "LogicalExpression",
  "ReturnStatement",
  "BlockStatement",
  "ArrowFunctionExpression",
  "FunctionExpression",
  "JSXExpressionContainer",
  "TSAsExpression",
  "TSSatisfiesExpression",
])

function propertyName(key) {
  if (key.type === "Identifier") return key.name
  if (key.type === "Literal") return String(key.value)
  return ""
}

const FUNCTIONS = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"])

function renderTarget(node, renderProps) {
  if (node.type === "FunctionDeclaration") return node.id ? { name: node.id.name } : null
  let child = node
  let parent = node.parent
  while (parent && PASS_THROUGH.has(parent.type)) {
    if (parent.type === "ConditionalExpression" && parent.test === child) return null
    child = parent
    parent = parent.parent
  }
  if (parent?.type === "JSXAttribute") return renderProps.has(parent.name.name) ? { part: true } : null
  if (parent?.type === "Property") {
    return parent.value === child && renderProps.has(propertyName(parent.key)) ? { part: true } : null
  }
  if (parent?.type === "FunctionDeclaration" && parent.id) return { name: parent.id.name }
  if (parent?.type === "VariableDeclarator" && parent.init === child && parent.id.type === "Identifier") {
    return { name: parent.id.name }
  }
  return null
}

function spreadsParameterOf(opening) {
  let fn = opening.parent
  while (fn && !FUNCTIONS.has(fn.type)) fn = fn.parent
  if (!fn) return null
  const params = new Set(fn.params.filter((param) => param.type === "Identifier").map((param) => param.name))
  const spreads = opening.attributes.some(
    (attr) =>
      attr.type === "JSXSpreadAttribute" && attr.argument.type === "Identifier" && params.has(attr.argument.name),
  )
  return spreads ? fn : null
}

function staticallyDisabled(opening) {
  const disabled = attribute(opening, "disabled")
  if (!disabled) return false
  return disabled.value === null || literalValue(disabled) === true
}

function suggestion(tag, opening) {
  if (tag !== "input") return BARE[tag]
  const type = literalValue(attribute(opening, "type"))
  return (typeof type === "string" && INPUT_COMPONENTS[type]) || "Input"
}

const noBareInteractive = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A bare <button>, <input>, <select> or <textarea> is invisible to agents: render the registry component, or the element as a UI SDK part's render.",
    },
    schema: [
      {
        type: "object",
        properties: {
          renderProps: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      bare: "Bare <{{tag}}>: agents can't see or operate it. Use {{component}} from the registry (Button, Input, Select, Textarea, Checkbox…), or render it as a UI SDK part's render={(part) => <{{tag}} {...part} />}.",
    },
  },
  create(context) {
    const renderProps = new Set(["render", ...(context.options[0]?.renderProps ?? [])])
    const renderedNames = new Set()
    const pending = []
    const report = (opening, tag) =>
      context.report({
        node: opening,
        messageId: "bare",
        data: { tag, component: suggestion(tag, opening) },
      })
    return {
      JSXAttribute(node) {
        if (!renderProps.has(node.name.name) || node.value?.type !== "JSXExpressionContainer") return
        const { expression } = node.value
        if (expression.type === "Identifier") renderedNames.add(expression.name)
        if (expression.type === "CallExpression" && expression.callee.type === "Identifier") {
          renderedNames.add(expression.callee.name)
        }
      },
      JSXElement(node) {
        const opening = node.openingElement
        if (opening.name.type !== "JSXIdentifier") return
        const tag = opening.name.name
        if (!(tag in BARE)) return
        if (tag === "input" && literalValue(attribute(opening, "type")) === "hidden") return
        if (staticallyDisabled(opening) || renderTarget(node, renderProps)?.part) return
        const fn = spreadsParameterOf(opening)
        const target = fn ? renderTarget(fn, renderProps) : null
        if (target?.part) return
        if (target?.name) pending.push({ opening, tag, name: target.name })
        else report(opening, tag)
      },
      "Program:exit"() {
        for (const { opening, tag, name } of pending) if (!renderedNames.has(name)) report(opening, tag)
      },
    }
  },
}

const DESTRUCTIVE_WORDS = [
  "delete",
  "remove",
  "discard",
  "erase",
  "revoke",
  "destroy",
  "purge",
  "wipe",
  "uninstall",
  "eliminar",
  "borrar",
  "quitar",
  "descartar",
  "revocar",
  "destruir",
  "vaciar",
  "desinstalar",
]
const DESTRUCTIVE_CONTROLS = [
  "Button",
  "MenuItem",
  "DropdownMenuItem",
  "ContextMenuItem",
  "MenubarItem",
  "CommandItem",
  "ListRowAction",
]
const CONFIRMING = [
  "ConfirmDialog",
  "ConfirmButton",
  "AlertDialogTrigger",
  "DialogTrigger",
  "DrawerTrigger",
  "PopoverTrigger",
]

function confirmedByContainer(node, confirming) {
  let parent = node.parent
  while (parent && parent.type !== "JSXElement" && parent.type !== "Program") parent = parent.parent
  if (parent?.type !== "JSXElement") return false
  const opening = parent.openingElement
  return confirming.has(elementName(opening.name)) || attribute(opening, "data-agent-confirm") !== undefined
}

function labelOf(node) {
  const opening = node.openingElement
  const named = literalValue(attribute(opening, "aria-label")) ?? literalValue(attribute(opening, "label"))
  if (typeof named === "string") return named.trim()
  return literalChildren(node.children) ?? ""
}

const destructiveNeedsConfirm = {
  meta: {
    type: "problem",
    docs: {
      description:
        'A destructive control (variant="destructive", or a label that deletes, removes or discards) carries data-agent-confirm, so an agent asks a person before it runs, or opens a ConfirmDialog or ConfirmButton.',
    },
    schema: [
      {
        type: "object",
        properties: {
          words: { type: "array", items: { type: "string" } },
          components: { type: "array", items: { type: "string" } },
          confirming: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      confirm:
        '{{name}} "{{label}}" is destructive and has no data-agent-confirm, so an agent runs it without asking. Add data-agent-confirm="<what it does>", or use ConfirmDialog or ConfirmButton.',
    },
  },
  create(context) {
    const options = context.options[0] ?? {}
    const words = new Set([...DESTRUCTIVE_WORDS, ...(options.words ?? [])].map((word) => word.toLowerCase()))
    const controls = new Set([...DESTRUCTIVE_CONTROLS, ...(options.components ?? [])])
    const confirming = new Set([...CONFIRMING, ...(options.confirming ?? [])])
    return {
      JSXElement(node) {
        const opening = node.openingElement
        const name = elementName(opening.name)
        if (!controls.has(name)) return
        if (opening.attributes.some((attr) => attr.type === "JSXSpreadAttribute")) return
        if (attribute(opening, "data-agent-confirm") || attribute(opening, "data-agent-hidden")) return
        const label = labelOf(node)
        const verb = label
          .split(/[^\p{L}]+/u)
          .find(Boolean)
          ?.toLowerCase()
        const destructive =
          literalValue(attribute(opening, "variant")) === "destructive" || (verb !== undefined && words.has(verb))
        if (!destructive || confirmedByContainer(node, confirming)) return
        context.report({
          node: opening,
          messageId: "confirm",
          data: { name, label: label || name },
        })
      },
    }
  },
}

export { DESTRUCTIVE_WORDS, destructiveNeedsConfirm, noBareInteractive }
