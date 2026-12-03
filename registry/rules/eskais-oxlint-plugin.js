import { actionLabel, actionOrder } from "./eskais-action-rules.js"
import themeUtilityTable from "./eskais-theme-utilities.js"

const CONTROLS = new Set(["Button", "Toggle"])
const TOOLTIP_WRAPPERS = new Set(["ControlTooltip", "TooltipTrigger"])

function elementName(name) {
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return ""
}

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

function attribute(opening, name) {
  return opening.attributes.find((attr) => attr.type === "JSXAttribute" && attr.name.name === name)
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
    docs: { description: "A component that scrolls its own content does it in a ScrollArea from scroll-area." },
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

function classStrings(check) {
  return {
    Literal(node) {
      if (typeof node.value === "string") check(node, node.value)
    },
    TemplateLiteral(node) {
      check(node, node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join(" "))
    },
  }
}

const TRANSITION = /(?:^|[\s"'`:!])(transition-all|transition-\[([^\]\s]*)\])(?=$|[\s"'`!])/g
const LAYOUT_PROPERTY =
  /^(?:width|height|min-width|min-height|max-width|max-height|top|left|right|bottom|inset(?:-[a-z-]+)?|margin(?:-[a-z-]+)?|padding(?:-[a-z-]+)?|grid-template-(?:rows|columns)|flex-basis|border-width|font-size|line-height|letter-spacing)$/

const noLayoutTransition = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Transitions move things with translate, scale and opacity: a width, height, inset, margin or padding transition lays the page out again on every frame and pushes what's around it.",
    },
    messages: {
      layout:
        "{{token}} animates {{property}}, which lays the page out every frame and moves what's beside it. Move it with translate or scale; for motion a person asked for (an accordion opening), disable this rule on the line before with the reason.",
      all: "transition-all also animates layout properties that change with the state. List the properties that move, and keep them to translate, scale, opacity and colours.",
    },
  },
  create(context) {
    return classStrings((node, text) => {
      for (const match of text.matchAll(TRANSITION)) {
        if (match[1] === "transition-all") {
          context.report({ node, messageId: "all" })
          return
        }
        const property = match[2].split(",").find((name) => LAYOUT_PROPERTY.test(name.trim()))
        if (property) {
          context.report({ node, messageId: "layout", data: { token: match[1], property } })
          return
        }
      }
    })
  },
}

const VIEWPORT_UNIT =
  /(?:^|[\s"'`:!])((?:min-|max-)?[wh]-screen)(?=$|[\s"'`!])|(?<![\dA-Za-z.])(100v[wh])(?![\dA-Za-z])/

const viewportUnits = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "100vh and 100vw ignore the mobile toolbar and the scrollbar: the layout jumps as the toolbar hides, and 100vw scrolls sideways under a classic scrollbar.",
    },
    messages: {
      unit: "{{token}} changes size as the mobile toolbar hides, or overflows under a scrollbar. Use 100dvh (h-dvh) for an app shell, 100svh (h-svh) for a section, and w-full instead of 100vw.",
    },
  },
  create(context) {
    return classStrings((node, text) => {
      const match = VIEWPORT_UNIT.exec(text)
      const token = match?.[1] ?? match?.[2]
      if (token) context.report({ node, messageId: "unit", data: { token } })
    })
  },
}

const STATE_FONT_WEIGHT =
  /(?:^|[\s"'`!])((?:[\w-]+:)*(?:hover|group-hover(?:\/[\w-]+)?|peer-hover(?:\/[\w-]+)?|focus|focus-visible|focus-within):(?:[\w-]+:)*font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black))(?=$|[\s"'`!])/

const noHoverFontWeight = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A font weight that changes on hover or focus widens the text and moves what's beside it under the pointer.",
    },
    messages: {
      weight:
        "{{token}} widens the text under the pointer and moves its neighbours. Keep the weight and show the state with a colour, a fill or an underline.",
    },
  },
  create(context) {
    return classStrings((node, text) => {
      const token = STATE_FONT_WEIGHT.exec(text)?.[1]
      if (token) context.report({ node, messageId: "weight", data: { token } })
    })
  },
}

function attributeText(attr) {
  if (!attr?.value) return undefined
  if (attr.value.type === "Literal") return typeof attr.value.value === "string" ? attr.value.value : undefined
  if (attr.value.type !== "JSXExpressionContainer") return undefined
  const expression = attr.value.expression
  if (expression.type === "Literal" && typeof expression.value === "string") return expression.value
  if (expression.type === "TemplateLiteral") return expression.quasis.map((quasi) => quasi.value.cooked ?? "").join(" ")
  return undefined
}

const SMALL_HEIGHT = /(?:^|\s)h-(?:1|1\.5|2|2\.5|3|3\.5|4|4\.5|5|6)(?=$|\s)/
const LINE_WIDTH = /(?:^|\s)(?:w-(?:full|\d+\/\d+|\d{2,})|max-w-[\w./-]+)(?=$|\s)/

const skeletonLineHeight = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A placeholder for a line of text is one line box high, so the text that replaces it doesn't change the height of its row.",
    },
    messages: {
      line: "A text-line Skeleton with a fixed height ({{height}}) is shorter than the line that replaces it. Use SkeletonLine (a line box high at the text size), or h-lh.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (elementName(node.name) !== "Skeleton") return
        const className = attributeText(attribute(node, "className"))
        if (!className || /(?:^|\s)size-/.test(className) || !LINE_WIDTH.test(className)) return
        const height = SMALL_HEIGHT.exec(className)?.[0].trim()
        if (height) context.report({ node, messageId: "line", data: { height } })
      },
    }
  },
}

const IMAGE_ELEMENTS = new Set(["img", "ThemedImage"])
const SIZED_BY_CLASS = /(?:^|[\s:])(?:aspect-|size-)/

const imageSize = {
  meta: {
    type: "problem",
    docs: {
      description:
        "An image without its size takes no room until it loads, then pushes everything below it down: give it width and height, or an aspect-ratio box.",
    },
    messages: {
      size: "<{{name}}> without width and height or an aspect-* class takes no room until it loads, then pushes what's below it. Pass its pixel width and height (CSS keeps height: auto), or size it with aspect-* or size-*.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const name = elementName(node.name)
        if (!IMAGE_ELEMENTS.has(name)) return
        if (node.attributes.some((attr) => attr.type === "JSXSpreadAttribute")) return
        if (attribute(node, "width") && attribute(node, "height")) return
        const className = attribute(node, "className")
        const classText = attributeText(className)
        if (className && (classText === undefined || SIZED_BY_CLASS.test(classText))) return
        context.report({ node, messageId: "size", data: { name } })
      },
    }
  },
}

const MOUNT_FLAG = /^(?:is|has)?(?:mounted|hydrated|client|ready)$/i

function returnsNothing(statement) {
  if (statement.type === "BlockStatement") return statement.body.length === 1 && returnsNothing(statement.body[0])
  if (statement.type !== "ReturnStatement") return false
  const value = statement.argument
  return (
    value === null ||
    (value.type === "Literal" && value.value === null) ||
    (value.type === "Identifier" && value.name === "undefined")
  )
}

const noMountGate = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Rendering nothing until mounted leaves the server's HTML empty there, and the content pushes the page when it appears after hydration.",
    },
    messages: {
      gate: "`if (!{{flag}}) return null` renders nothing on the server and pushes the page when it appears. Render the server-safe version at the same size, and read browser-only values with useSyncExternalStore and a server snapshot.",
    },
  },
  create(context) {
    return {
      IfStatement(node) {
        const test = node.test
        if (test.type !== "UnaryExpression" || test.operator !== "!" || test.argument.type !== "Identifier") return
        if (!MOUNT_FLAG.test(test.argument.name) || !returnsNothing(node.consequent)) return
        context.report({ node, messageId: "gate", data: { flag: test.argument.name } })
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
    const entry = { roots: new Set(group.roots), negative: new Set(group.negative), list: group.roots.toSorted(byUse) }
    for (const token of group.tokens) tokens.set(token, entry)
  }
  const names = [...tokens.keys()].toSorted((a, b) => b.length - a.length)
  return { roots, tokens, names }
}

function splitVariants(className) {
  let depth = 0
  let start = 0
  const parts = []
  for (let index = 0; index < className.length; index++) {
    const char = className[index]
    if (char === "[" || char === "(") depth++
    else if (char === "]" || char === ")") depth--
    else if (char === ":" && depth === 0) {
      parts.push(className.slice(start, index))
      start = index + 1
    }
  }
  return { variants: parts, utility: className.slice(start) }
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

const CLASS_FUNCTIONS = ["cn", "cx", "clsx", "cva", "tv", "twMerge", "twJoin", "classNames", "cnState"]
const CLASS_NAME = /(?:^class|className|ClassName|classes|Classes)$/

function calleeName(callee) {
  if (callee.type === "Identifier") return callee.name
  if (callee.type === "MemberExpression" && callee.property.type === "Identifier") return callee.property.name
  return ""
}

function keyName(key) {
  if (key.type === "Identifier") return key.name
  if (key.type === "Literal") return String(key.value)
  return ""
}

function inClassContext(node, functions) {
  let child = node
  let parent = node.parent
  while (parent) {
    switch (parent.type) {
      case "JSXAttribute":
        return CLASS_NAME.test(parent.name.name)
      case "CallExpression":
        if (parent.callee === child) return false
        if (functions.has(calleeName(parent.callee))) return true
        return false
      case "VariableDeclarator":
        return parent.init === child && parent.id.type === "Identifier" && CLASS_NAME.test(parent.id.name)
      case "Property":
        if (parent.key === child) return false
        if (CLASS_NAME.test(keyName(parent.key))) return true
        break
      case "TaggedTemplateExpression":
      case "ImportDeclaration":
      case "ExportNamedDeclaration":
      case "ExportAllDeclaration":
        return false
      case "ConditionalExpression":
        if (parent.test === child) return false
        break
      case "ArrayExpression":
      case "ObjectExpression":
      case "LogicalExpression":
      case "BinaryExpression":
      case "TemplateLiteral":
      case "JSXExpressionContainer":
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "SpreadElement":
        break
      default:
        return false
    }
    child = parent
    parent = parent.parent
  }
  return false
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
          data: { className, token: found.token, known, replacement: found.replacement ?? "" },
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
  iconButtonNeedsLabel,
  imageSize,
  noHoverFontWeight,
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
    "icon-button-needs-label": iconButtonNeedsLabel,
    "image-size": imageSize,
    "no-hover-font-weight": noHoverFontWeight,
    "no-inline-icons": noInlineIcons,
    "no-layout-transition": noLayoutTransition,
    "no-mount-gate": noMountGate,
    "scroll-area": scrollArea,
    "skeleton-line-height": skeletonLineHeight,
    "theme-utilities": themeUtilities,
    "viewport-units": viewportUnits,
  },
}
