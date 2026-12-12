const LABELLED = { Button: ["children"], ConfirmButton: ["children"], FormActions: ["submitLabel", "cancel"] }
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

function literalValue(attr) {
  if (!attr?.value) return undefined
  if (attr.value.type === "Literal") return attr.value.value
  const expression = attr.value.type === "JSXExpressionContainer" ? attr.value.expression : null
  if (expression?.type === "Literal") return expression.value
  if (expression?.type === "TemplateLiteral" && expression.expressions.length === 0) {
    return expression.quasis[0]?.value.cooked
  }
  return undefined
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

function words(label) {
  return label.split(" ").filter((word) => /[\p{L}\p{N}]/u.test(word))
}

const actionLabel = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "An action button names its action in a few words, a verb first: Save, Discard, Delete project. The explanation goes in the dialog's description or the button's tooltip.",
    },
    schema: [
      {
        type: "object",
        properties: {
          maxWords: { type: "integer", minimum: 1 },
          allow: { type: "array", items: { type: "string" } },
          components: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      long: '"{{label}}" has {{count}} words for an action. Name it with a verb in at most {{max}}, like "Save" or "Delete project", and explain the rest in the description or a tooltip.',
    },
  },
  create(context) {
    const options = context.options[0] ?? {}
    const max = options.maxWords ?? 3
    const allow = new Set(options.allow ?? [])
    const components = { ...LABELLED, ...options.components }
    const check = (node, label) => {
      if (label === null || label === undefined || typeof label !== "string") return
      const trimmed = label.replaceAll(/\s+/g, " ").trim()
      const count = words(trimmed).length
      if (count <= max || allow.has(trimmed)) return
      context.report({ node, messageId: "long", data: { label: trimmed, count: String(count), max: String(max) } })
    }
    return {
      JSXElement(node) {
        const props = components[elementName(node.openingElement.name)]
        if (!props) return
        for (const prop of props) {
          if (prop === "children") check(node.openingElement, literalChildren(node.children))
          else {
            const attr = attribute(node.openingElement, prop)
            if (attr) check(attr, literalValue(attr))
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
