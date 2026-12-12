import { messagesFor, plainMessage } from "./eskais-message-catalogs.js"

const LABELLED = {
  Button: ["children"],
  ConfirmButton: ["children"],
  ConfirmDialog: ["labels.confirm", "labels.cancel"],
  FormActions: ["labels.submit", "cancel"],
  FormDialog: ["labels.submit", "labels.cancel"],
  PillDialog: ["labels.confirm", "labels.cancel"],
}
const FOOTERS = ["DialogFooter", "AlertDialogFooter", "DrawerFooter", "SheetFooter", "CardFooter"]
const ACTIONS = ["Button", "ConfirmButton"]
const CLOSERS = ["DialogClose", "DrawerClose", "PopoverClose", "AlertDialogCancel", "SheetClose"]

function elementName(name) {
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return ""
}

function attribute(opening, name) {
  return opening.attributes.find((attr) => attr.type === "JSXAttribute" && attr.name.name === name)
}

function attributeExpression(attr) {
  const value = attr?.value
  return value?.type === "JSXExpressionContainer" ? value.expression : value
}

function literalOf(expression) {
  if (expression?.type === "Literal") return expression.value
  if (expression?.type === "TemplateLiteral" && expression.expressions.length === 0) {
    return expression.quasis[0]?.value.cooked
  }
  return undefined
}

function literalValue(attr) {
  return literalOf(attributeExpression(attr))
}

function entryOf(object, name) {
  if (object?.type !== "ObjectExpression") return undefined
  return object.properties.find(
    (entry) => entry.type === "Property" && !entry.computed && (entry.key.name ?? entry.key.value) === name,
  )
}

function propAt(opening, path) {
  const [name, ...keys] = path.split(".")
  let node = attribute(opening, name)
  let expression = attributeExpression(node)
  for (const key of keys) {
    node = entryOf(expression, key)
    expression = node?.value
  }
  return node ? { node, expression } : undefined
}

function isIcon(node) {
  if (node.type !== "JSXElement") return false
  const name = elementName(node.openingElement.name)
  return name === "Icon" || name.endsWith("Icon") || name === "Kbd"
}

function literalChildren(children) {
  let text = ""
  for (const child of children) {
    if (child.type === "JSXText") text += child.value
    else if (child.type === "JSXExpressionContainer") {
      const { expression } = child
      if (expression.type === "JSXEmptyExpression") continue
      if (expression.type === "Literal" && typeof expression.value === "string") text += expression.value
      else if (!isIcon(expression)) return null
    } else if (!isIcon(child)) return null
  }
  return text.replaceAll(/\s+/g, " ").trim()
}

function keyOf(expression, translators) {
  if (expression?.type !== "CallExpression") return undefined
  const { callee } = expression
  const name =
    callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" ? callee.property.name : ""
  if (!translators.has(name)) return undefined
  const [first] = expression.arguments
  if (first?.type === "Literal" && typeof first.value === "string") return first.value
  if (first?.type === "TemplateLiteral" && first.expressions.length === 0) return first.quasis[0]?.value.cooked
  return keyOf(first, translators)
}

function childKey(children, translators) {
  let key
  for (const child of children) {
    if (child.type === "JSXText") {
      if (child.value.trim() !== "") return undefined
    } else if (child.type === "JSXExpressionContainer") {
      if (child.expression.type === "JSXEmptyExpression") continue
      const found = keyOf(child.expression, translators)
      if (found !== undefined && key === undefined) key = found
      else if (!isIcon(child.expression)) return undefined
    } else if (!isIcon(child)) return undefined
  }
  return key
}

function words(label) {
  return label.split(" ").filter((word) => /[\p{L}\p{N}]/u.test(word))
}

const actionLabel = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        'An action button names its action in a few words, a verb first: Save, Discard, Delete project. The explanation goes in the dialog\'s description or the button\'s tooltip. A label written as t("key") or msg("key") is read in every language of the nearest messages, locales or i18n folder (or the `messages` folders).',
    },
    schema: [
      {
        type: "object",
        properties: {
          maxWords: { type: "integer", minimum: 1 },
          allow: { type: "array", items: { type: "string" } },
          components: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } },
          messages: { anyOf: [{ type: "array", items: { type: "string" } }, { enum: [false] }] },
          translators: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      long: '"{{label}}" has {{count}} words for an action. Name it with a verb in at most {{max}}, like "Save" or "Delete project", and explain the rest in the description or a tooltip.',
      longMessage:
        '"{{label}}" ({{key}} in {{locale}}) has {{count}} words for an action. Word it with a verb in at most {{max}}, like "Save" or "Delete project", and explain the rest in the description or a tooltip.',
    },
  },
  create(context) {
    const options = context.options[0] ?? {}
    const max = options.maxWords ?? 3
    const allow = new Set(options.allow ?? [])
    const components = { ...LABELLED, ...options.components }
    const translators = new Set(options.translators ?? ["t", "msg"])
    const where = {
      filename: context.filename ?? context.getFilename?.() ?? "",
      cwd: context.cwd ?? context.getCwd?.() ?? process.cwd(),
      folders: Array.isArray(options.messages) ? options.messages : undefined,
    }
    const tooLong = (label) => {
      const trimmed = label.replaceAll(/\s+/g, " ").trim()
      const count = words(trimmed).length
      return count <= max || allow.has(trimmed) ? undefined : { label: trimmed, count: String(count), max: String(max) }
    }
    const check = (node, label) => {
      if (label === null || label === undefined || typeof label !== "string") return
      const data = tooLong(label)
      if (data) context.report({ node, messageId: "long", data })
    }
    const checkKey = (node, key) => {
      if (key === undefined || options.messages === false) return
      for (const { code, message } of messagesFor(key, where)) {
        const data = tooLong(plainMessage(message))
        if (data) context.report({ node, messageId: "longMessage", data: { ...data, key, locale: code } })
      }
    }
    return {
      JSXElement(node) {
        const props = components[elementName(node.openingElement.name)]
        if (!props) return
        for (const prop of props) {
          if (prop === "children") {
            check(node.openingElement, literalChildren(node.children))
            checkKey(node.openingElement, childKey(node.children, translators))
          } else {
            const found = propAt(node.openingElement, prop)
            if (found) {
              check(found.node, literalOf(found.expression))
              checkKey(found.node, keyOf(found.expression, translators))
            }
          }
        }
      },
    }
  },
}

function classNameOf(opening) {
  const value = literalValue(attribute(opening, "className"))
  if (typeof value === "string") return value
  const expression = attribute(opening, "className")?.value?.expression
  if (expression?.type !== "CallExpression") return ""
  return expression.arguments
    .map((argument) => (argument.type === "Literal" && typeof argument.value === "string" ? argument.value : ""))
    .join(" ")
}

function utility(className) {
  return className.slice(className.lastIndexOf(":") + 1)
}

function isActionRow(opening, footers) {
  if (footers.has(elementName(opening.name))) return true
  const classes = classNameOf(opening).split(/\s+/)
  const flex = classes.some((className) => utility(className) === "flex" || utility(className) === "inline-flex")
  const stacked = classes.includes("flex-col") && !classes.some((className) => className.endsWith(":flex-row"))
  return flex && !stacked && classes.some((className) => utility(className) === "justify-end")
}

const actionOrder = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "In a dialog footer or an action row, the primary action (the submit, the default variant, or a named component) sits at the same end every time: the logical end by default, so bottom right in a left-to-right page.",
    },
    schema: [
      {
        type: "object",
        properties: {
          primary: { enum: ["end", "start"] },
          footers: { type: "array", items: { type: "string" } },
          actions: { type: "array", items: { type: "string" } },
          primaryComponents: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      order:
        'The primary action "{{label}}" goes {{where}} in {{container}}, so a person finds it in the same place in every form and dialog.',
    },
  },
  create(context) {
    const options = context.options[0] ?? {}
    const primaryAt = options.primary ?? "end"
    const footers = new Set(options.footers ?? FOOTERS)
    const named = new Set(options.primaryComponents ?? [])
    const actionNames = new Set([...(options.actions ?? ACTIONS), ...named])
    const closers = new Set(CLOSERS)
    return {
      JSXElement(node) {
        const opening = node.openingElement
        if (!isActionRow(opening, footers)) return
        const actions = node.children.filter((child) => {
          if (child.type !== "JSXElement") return false
          const name = elementName(child.openingElement.name)
          return actionNames.has(name) || closers.has(name)
        })
        if (actions.length < 2) return
        const primaries = (kind) =>
          actions.filter((action) => {
            const child = action.openingElement
            const name = elementName(child.name)
            if (closers.has(name)) return false
            if (named.has(name)) return true
            if (kind === "submit") return literalValue(attribute(child, "type")) === "submit"
            const variant = attribute(child, "variant")
            return variant === undefined || ["default", "destructive"].includes(literalValue(variant))
          })
        const submits = primaries("submit")
        const candidates = submits.length > 0 ? submits : primaries("look")
        if (candidates.length !== 1) return
        const primary = candidates[0]
        const expected = primaryAt === "end" ? actions.at(-1) : actions[0]
        if (primary === expected) return
        context.report({
          node: primary.openingElement,
          messageId: "order",
          data: {
            label: literalChildren(primary.children) || elementName(primary.openingElement.name),
            where: primaryAt === "end" ? "last, at the row's logical end," : "first, at the row's logical start,",
            container: footers.has(elementName(opening.name)) ? elementName(opening.name) : "this action row",
          },
        })
      },
    }
  },
}

export { actionLabel, actionOrder, attribute, elementName, literalChildren, literalValue }
