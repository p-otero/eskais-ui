import { attribute, elementName } from "./eskais-class-context.js"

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

export { imageSize, noHoverFontWeight, noLayoutTransition, noMountGate, skeletonLineHeight, viewportUnits }
