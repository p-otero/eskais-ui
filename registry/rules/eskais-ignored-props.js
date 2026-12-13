import { attribute } from "./eskais-class-context.js"

/**
 * `when`: `{ prop, value, member?, default? }` (a literal or `member.value`; `default` counts a missing prop),
 * `{ prop, present: true }` (a visibly defined value, not a variable) or `{ prop, absent: true }`. An element counts only
 * when imported from one of `modules` (the path's last segment); entries without `modules` match any element.
 */
const IGNORED_PROPS = [
  {
    component: "PageLayout",
    modules: ["page-layout"],
    when: { prop: "variant", value: "workspace", member: "PageLayoutVariant" },
    ignored: ["width"],
    message:
      '`width` has no effect with `variant="workspace"`: workspace drops the padding and the width cap. Remove `variant` to get the padded page, or remove `width`.',
  },
  {
    component: "Section",
    modules: ["section"],
    when: { prop: "surface", value: "none" },
    ignored: ["padding"],
    message:
      '`padding` has no effect with `surface="none"`: a section without a box has no inset to tighten. Remove `padding`, or give it a surface.',
  },
  {
    component: "SidebarBrand",
    modules: ["sidebar-brand", "sidebar"],
    when: { prop: "menu", present: true },
    ignored: ["href", "link"],
    message:
      "`{{prop}}` has no effect with `menu`: the brand becomes the menu's trigger, not a link. Remove `{{prop}}`, or put a home link in the menu.",
  },
  {
    component: "ServerDataTable",
    modules: ["server-data-table"],
    when: { prop: "toolbar", present: true },
    ignored: ["filterUi"],
    message:
      "`filterUi` has no effect with `toolbar`: your toolbar replaces the built-in filter UI. Remove `filterUi`, or remove `toolbar` to get the built-in one.",
  },
  {
    component: "Badge",
    modules: ["badge"],
    when: { prop: "tone", present: true },
    ignored: ["variant"],
    message:
      "`variant` has no effect with `tone`: a toned badge takes its colours from the tone. Remove `variant`, or remove `tone` for an untoned look.",
  },
  {
    component: "UsageTable",
    modules: ["usage"],
    when: { prop: "columns", present: true },
    ignored: ["usage"],
    message:
      "`usage` has no effect with `columns`: the table shows the columns' summaries. Put the summary in a column, or remove `columns`.",
  },
  {
    component: "VoiceInput",
    modules: ["voice-input"],
    when: { prop: "elapsed", present: true },
    ignored: ["startedAt"],
    message:
      "`startedAt` has no effect with `elapsed`: the timer shows the seconds you pass. Remove one of them: `startedAt` to let the bar count, `elapsed` to keep the time yourself.",
  },
  {
    component: "VoiceInput",
    modules: ["voice-input"],
    when: { prop: "variant", value: "button", default: true },
    ignored: ["startedAt", "elapsed"],
    message:
      '`{{prop}}` has no effect without `variant="bar"`: only the bar shows the time. Set `variant="bar"`, or remove `{{prop}}`.',
  },
  ...["value", "defaultValue", "onValueChange"].map((prop) => ({
    component: "List",
    modules: ["list", "list-item"],
    when: { prop, present: true },
    ignored: ["sortable"],
    message: `\`sortable\` has no effect with \`${prop}\`: a List with \`value\`, \`defaultValue\` or \`onValueChange\` is a listbox, whose rows are options and don't reorder. Remove \`sortable\`, or the selection.`,
  })),
  {
    component: "SidebarGroup",
    modules: ["sidebar-items", "sidebar"],
    when: { prop: "label", absent: true },
    ignored: ["collapsible"],
    message:
      "`collapsible` has no effect without `label`: the label is the button that folds the group. Give the group a `label`, or remove `collapsible`.",
  },
  {
    component: "SidebarGroup",
    modules: ["sidebar-items", "sidebar"],
    when: { prop: "collapsible", value: false, default: true },
    ignored: ["open", "defaultOpen", "onOpenChange"],
    message:
      "`{{prop}}` has no effect without `collapsible`: only a collapsible group opens and closes. Add `collapsible`, or remove `{{prop}}`.",
  },
  {
    component: "DataTable",
    modules: ["data-table"],
    when: { prop: "manual", value: false, default: true },
    ignored: ["total", "pageCount"],
    message:
      "`{{prop}}` has no effect without `manual`: the table pages its own `rows`. Add `manual` when the server pages, or remove `{{prop}}`.",
  },
  {
    component: "Select",
    modules: ["select"],
    when: { prop: "options", absent: true },
    ignored: ["aria-label", "size", "triggerProps"],
    message:
      "`{{prop}}` has no effect without `options`: it reaches the trigger Select renders from `options`. With children, set it on your `SelectTrigger`.",
  },
  {
    component: "Select",
    modules: ["select"],
    when: { prop: "multiple", value: true },
    ignored: ["emptyOption"],
    message:
      "`emptyOption` has no effect with `multiple`: a multiple select clears by unchecking its choices. Remove `emptyOption`.",
  },
  {
    component: "CommandItem",
    modules: ["command"],
    when: { prop: "href", absent: true },
    ignored: ["onFollow", "fast"],
    message:
      "`{{prop}}` has no effect without `href`: only a command that is a link is followed. Add `href`, or remove `{{prop}}`.",
  },
]

const DEFINED = new Set([
  "Literal",
  "TemplateLiteral",
  "JSXElement",
  "JSXFragment",
  "ObjectExpression",
  "ArrayExpression",
  "ArrowFunctionExpression",
  "FunctionExpression",
])

function expressionOf(attr) {
  if (!attr.value) return { type: "Literal", value: true }
  if (attr.value.type === "JSXExpressionContainer") return attr.value.expression
  return attr.value
}

function hasValue(attr, { value, member }) {
  const expression = expressionOf(attr)
  if (expression.type === "Literal") return expression.value === value
  if (expression.type === "TemplateLiteral") {
    return expression.expressions.length === 0 && expression.quasis[0]?.value.cooked === value
  }
  return (
    member !== undefined &&
    expression.type === "MemberExpression" &&
    !expression.computed &&
    expression.object.type === "Identifier" &&
    expression.object.name === member &&
    expression.property.name === value
  )
}

function isDefined(attr) {
  const expression = expressionOf(attr)
  return DEFINED.has(expression.type) && !(expression.type === "Literal" && expression.value === undefined)
}

function conditionHolds(opening, when) {
  const attr = attribute(opening, when.prop)
  const spread = opening.attributes.some((item) => item.type === "JSXSpreadAttribute")
  if (!attr) return (when.absent === true || when.default === true) && !spread
  const spreadAfter = opening.attributes
    .slice(opening.attributes.indexOf(attr) + 1)
    .some((item) => item.type === "JSXSpreadAttribute")
  if (spreadAfter || when.absent) return false
  return when.present ? isDefined(attr) : hasValue(attr, when)
}

function writtenAttribute(opening, name) {
  const attr = attribute(opening, name)
  if (!attr) return undefined
  const expression = expressionOf(attr)
  return expression.type === "Identifier" && expression.name === "undefined" ? undefined : attr
}

function importedComponent(imports, name) {
  if (name.type === "JSXIdentifier") {
    const found = imports.get(name.name)
    if (!found) return { name: name.name, module: undefined }
    return found.imported === "*" || found.imported === "default"
      ? undefined
      : { name: found.imported, module: found.module }
  }
  if (name.type === "JSXMemberExpression" && name.object.type === "JSXIdentifier") {
    const found = imports.get(name.object.name)
    return found?.imported === "*" ? { name: name.property.name, module: found.module } : undefined
  }
  return undefined
}

const noIgnoredProps = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A prop a registry component documents as having no effect under another prop's value, like PageLayout's width with the workspace variant: the prop is dropped without an error.",
    },
    schema: [
      {
        type: "object",
        properties: {
          cases: {
            type: "array",
            items: {
              type: "object",
              properties: {
                component: { type: "string" },
                when: { type: "object" },
                ignored: { type: "array", items: { type: "string" } },
                message: { type: "string" },
              },
              required: ["component", "when", "ignored", "message"],
            },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const byComponent = new Map()
    for (const entry of [...IGNORED_PROPS, ...(context.options[0]?.cases ?? [])]) {
      byComponent.set(entry.component, [...(byComponent.get(entry.component) ?? []), entry])
    }
    const imports = new Map()
    return {
      ImportDeclaration(node) {
        const module = String(node.source.value).split("/").pop()
        for (const specifier of node.specifiers) {
          const imported =
            specifier.type === "ImportSpecifier"
              ? (specifier.imported.name ?? specifier.imported.value)
              : specifier.type === "ImportNamespaceSpecifier"
                ? "*"
                : "default"
          imports.set(specifier.local.name, { imported, module })
        }
      },
      JSXOpeningElement(node) {
        const found = importedComponent(imports, node.name)
        const entries = found && byComponent.get(found.name)
        if (!entries) return
        for (const entry of entries) {
          if (entry.modules && !entry.modules.includes(found.module)) continue
          if (!conditionHolds(node, entry.when)) continue
          for (const prop of entry.ignored) {
            const attr = writtenAttribute(node, prop)
            if (attr)
              context.report({
                node: attr,
                message: entry.message.replaceAll("{{prop}}", prop),
              })
          }
        }
      },
    }
  },
}

export { IGNORED_PROPS, noIgnoredProps }
