import { actionLabel, actionOrder } from "./eskais-action-rules.js"
import { destructiveNeedsConfirm, noBareInteractive } from "./eskais-agent-rules.js"
import { attribute, CLASS_FUNCTIONS, elementName, inClassContext, splitVariants } from "./eskais-class-context.js"
import { dataThroughResource } from "./eskais-data-through-resource.js"
import { noFixedWait } from "./eskais-fixed-wait.js"
import { floatingElevation } from "./eskais-floating-elevation.js"
import { noIgnoredProps } from "./eskais-ignored-props.js"
import {
  imageSize,
  noHoverFontWeight,
  noLayoutTransition,
  noMountGate,
  skeletonLineHeight,
  viewportUnits,
} from "./eskais-layout-rules.js"
import themeUtilityTable from "./eskais-theme-utilities.js"

const CONTROLS = new Set(["Button", "Toggle"])
const TOOLTIP_WRAPPERS = new Set(["ControlTooltip", "TooltipTrigger"])

function isIconElement(node) {
  if (node.type !== "JSXElement") return false
  const name = elementName(node.openingElement.name)
  return name === "Icon" || name.endsWith("Icon")
}

function isIconExpression(node) {
  if (isIconElement(node)) return true
  if (node.type === "ConditionalExpression")
    return isIconExpression(node.consequent) && isIconExpression(node.alternate)
  if (node.type === "LogicalExpression") return isIconExpression(node.right)
  return false
}

function iconOnly(children) {
  let icons = 0
  for (const child of children) {
    if (child.type === "JSXText") {
      if (child.value.trim() !== "") return false
    } else if (child.type === "JSXExpressionContainer") {
      if (child.expression.type === "JSXEmptyExpression") continue
      if (!isIconExpression(child.expression)) return false
      icons++
    } else if (isIconElement(child)) {
      icons++
    } else {
      return false
    }
  }
  return icons > 0
}

function isIconSize(attr) {
  if (!attr?.value) return false
  if (attr.value.type === "Literal") return attr.value.value === "icon"
  const sizeOnlyKnownAtRuntime =
    attr.value.type === "JSXExpressionContainer" && attr.value.expression.type !== "Literal"
  return sizeOnlyKnownAtRuntime
}

function insideTooltip(node) {
  let parent = node.parent
  if (parent?.type === "JSXElement") return TOOLTIP_WRAPPERS.has(elementName(parent.openingElement.name))
  while (parent && parent.type !== "JSXAttribute") {
    if (parent.type === "JSXElement" || parent.type === "Program") return false
    parent = parent.parent
  }
  const opening = parent?.parent
  return opening?.type === "JSXOpeningElement" && TOOLTIP_WRAPPERS.has(elementName(opening.name))
}

const iconButtonNeedsLabel = {
  meta: {
    type: "problem",
    docs: {
      description:
        'An icon-only Button or Toggle takes size="icon" and an aria-label, so it has a name and shows it in a tooltip.',
    },
    messages: {
      label: 'Icon-only {{name}} without a name. Give it size="icon" and an aria-label: the tooltip shows the label.',
      size: 'Icon-only {{name}} without size="icon", so it shows no tooltip. Use size="icon" (resize it with a class).',
    },
  },
  create(context) {
    return {
      JSXElement(node) {
        const opening = node.openingElement
        const name = elementName(opening.name)
        if (!CONTROLS.has(name) || !iconOnly(node.children)) return
        if (opening.attributes.some((attr) => attr.type === "JSXSpreadAttribute")) return
        if (insideTooltip(node)) return
        const labelled = attribute(opening, "aria-label") ?? attribute(opening, "aria-labelledby")
        if (!labelled) {
          context.report({ node: opening, messageId: "label", data: { name } })
          return
        }
        if (!isIconSize(attribute(opening, "size")) && !attribute(opening, "tooltip")) {
          context.report({ node: opening, messageId: "size", data: { name } })
        }
      },
    }
  },
}

const OVERFLOW = /(?:^|[\s"'`:!])(overflow-(?:[xy]-)?(?:auto|scroll))(?=$|[\s"'`!])/

const scrollArea = {
  meta: {
    type: "suggestion",
    docs: {
      description: "A component that scrolls its own content does it in a ScrollArea from scroll-area.",
    },
    messages: {
      bare: 'Bare {{token}}: scroll in a ScrollArea from "scroll-area" (its viewport sets the overflow and draws the scrollbar), or disable this rule on the line before with the reason.',
    },
  },
  create(context) {
    const check = (node, text) => {
      const token = OVERFLOW.exec(text)?.[1]
      if (token) context.report({ node, messageId: "bare", data: { token } })
    }
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value)
      },
      TemplateLiteral(node) {
        check(node, node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join(" "))
      },
    }
  },
}

const SHORTHAND_AXES = {
  p: ["px", "py"],
  m: ["mx", "my"],
  inset: ["inset-x", "inset-y"],
  "scroll-p": ["scroll-px", "scroll-py"],
  "scroll-m": ["scroll-mx", "scroll-my"],
}

const COMMON_ROOTS = [
  "p",
  "px",
  "py",
  "m",
  "mx",
  "my",
  "gap",
  "inset",
  "w",
  "h",
  "size",
  "rounded",
  "shadow",
  "text",
  "bg",
  "border",
  "z",
  "duration",
  "ease",
  "tracking",
]

function rootRank(root) {
  return COMMON_ROOTS.includes(root) ? COMMON_ROOTS.indexOf(root) : COMMON_ROOTS.length
}

function byUse(a, b) {
  return rootRank(a) - rootRank(b) || a.localeCompare(b)
}

function themeUtilityIndex(table) {
  const roots = new Set(table.roots)
  const tokens = new Map()
  for (const group of table.groups) {
    const entry = {
      roots: new Set(group.roots),
      negative: new Set(group.negative),
      list: group.roots.toSorted(byUse),
    }
    for (const token of group.tokens) tokens.set(token, entry)
  }
  const names = [...tokens.keys()].toSorted((a, b) => b.length - a.length)
  return { roots, tokens, names }
}

function unknownThemeUtility(index, className) {
  const { variants, utility } = splitVariants(className)
  if (/[[\]()]/.test(utility)) return null
  const leading = utility.startsWith("!")
  const trailing = utility.endsWith("!")
  let base = utility.slice(leading ? 1 : 0, trailing ? -1 : undefined).replace(/\/[\w.]+$/, "")
  const negative = base.startsWith("-")
  if (negative) base = base.slice(1)
  let unknown = null
  for (const token of index.names) {
    if (!base.endsWith(`-${token}`)) continue
    const root = base.slice(0, -token.length - 1)
    if (!index.roots.has(root)) continue
    const entry = index.tokens.get(token)
    if (entry.roots.has(root) && (!negative || entry.negative.has(root))) return null
    unknown ??= { root, token, entry }
  }
  if (!unknown) return null
  const wrap = (root) =>
    [...variants, `${leading ? "!" : ""}${negative ? "-" : ""}${root}-${unknown.token}${trailing ? "!" : ""}`].join(":")
  const axes = SHORTHAND_AXES[unknown.root]
  const fixable = axes?.every(
    (root) => unknown.entry.roots.has(root) && (!negative || unknown.entry.negative.has(root)),
  )
  return {
    token: unknown.token,
    known: unknown.entry.list.map((root) => `${root}-${unknown.token}`),
    replacement: fixable ? axes.map(wrap).join(" ") : null,
  }
}

const themeUtilities = {
  meta: {
    type: "problem",
    fixable: "code",
    docs: {
      description:
        "A utility that pairs a theme token with a root the theme doesn't define, like p-inset-item: Tailwind generates no CSS for it.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allow: { type: "array", items: { type: "string" } },
          functions: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      unknown:
        '"{{className}}" generates no CSS: the theme has {{token}} only as {{known}}. Tailwind ignores an unknown class without a warning.',
      replace:
        '"{{className}}" generates no CSS: {{token}} has no shorthand, so write "{{replacement}}". Tailwind ignores an unknown class without a warning.',
    },
  },
  create(context) {
    const index = themeUtilityIndex(themeUtilityTable)
    const allow = new Set(context.options[0]?.allow ?? [])
    const functions = new Set([...CLASS_FUNCTIONS, ...(context.options[0]?.functions ?? [])])
    const source = context.sourceCode
    const check = (node, text, start) => {
      for (const match of text.matchAll(/[^\s"'`]+/g)) {
        const className = match[0]
        if (allow.has(className)) continue
        const found = unknownThemeUtility(index, className)
        if (!found) continue
        const from = start + match.index
        const at =
          source.text.slice(from, from + className.length) === className ? [from, from + className.length] : null
        const known =
          found.known.length > 6
            ? `${found.known.slice(0, 6).join(", ")} and ${String(found.known.length - 6)} more`
            : found.known.join(", ")
        context.report({
          node,
          messageId: found.replacement ? "replace" : "unknown",
          data: {
            className,
            token: found.token,
            known,
            replacement: found.replacement ?? "",
          },
          fix: found.replacement && at ? (fixer) => fixer.replaceTextRange(at, found.replacement) : undefined,
        })
      }
    }
    return {
      Literal(node) {
        if (typeof node.value === "string" && inClassContext(node, functions)) {
          check(node, source.getText(node), node.range[0])
        }
      },
      TemplateElement(node) {
        if (inClassContext(node.parent, functions)) check(node, source.getText(node), node.range[0])
      },
    }
  },
}

const noInlineIcons = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Icons come from lucide-react; any inline <svg>, whatever its function is called, is a drawing that isn't an icon.",
    },
    messages: {
      svg: "Hand-drawn <svg>. Import the icon from lucide-react; for a drawing that is not an icon, disable this rule on the line before with the reason.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type === "JSXIdentifier" && node.name.name === "svg") context.report({ node, messageId: "svg" })
      },
    }
  },
}

export {
  actionLabel,
  actionOrder,
  dataThroughResource,
  destructiveNeedsConfirm,
  floatingElevation,
  iconButtonNeedsLabel,
  imageSize,
  noBareInteractive,
  noFixedWait,
  noHoverFontWeight,
  noIgnoredProps,
  noInlineIcons,
  noLayoutTransition,
  noMountGate,
  scrollArea,
  skeletonLineHeight,
  themeUtilities,
  viewportUnits,
}

export default {
  meta: { name: "eskais" },
  rules: {
    "action-label": actionLabel,
    "action-order": actionOrder,
    "data-through-resource": dataThroughResource,
    "destructive-needs-confirm": destructiveNeedsConfirm,
    "floating-elevation": floatingElevation,
    "icon-button-needs-label": iconButtonNeedsLabel,
    "image-size": imageSize,
    "no-bare-interactive": noBareInteractive,
    "no-fixed-wait": noFixedWait,
    "no-hover-font-weight": noHoverFontWeight,
    "no-ignored-props": noIgnoredProps,
    "no-inline-icons": noInlineIcons,
    "no-layout-transition": noLayoutTransition,
    "no-mount-gate": noMountGate,
    "scroll-area": scrollArea,
    "skeleton-line-height": skeletonLineHeight,
    "theme-utilities": themeUtilities,
    "viewport-units": viewportUnits,
  },
}
