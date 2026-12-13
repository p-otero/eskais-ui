import { attribute, CLASS_FUNCTION_SET, elementName, inClassContext, splitVariants } from "./eskais-class-context.js"

const FLOATING_UTILITIES = new Set(["shadow-floating", "surface-floating", "bg-floating", "backdrop-floating"])
const PLACED = new Set([
  "fixed",
  "absolute",
  "sticky",
  "z-popover",
  "z-toast",
  "z-overlay",
  "z-sticky",
  "pointer-events-auto",
  "origin-(--transform-origin)",
])
const LIFTED = /^(?:group-|peer-)?data-(?:moving|dragging|dragged|grabbed|lifted)(?:\/[\w-]+)?$/
const IN_PAGE_CLASSES = new Set(["bg-card", "rounded-surface", "shadow-surface"])
const IN_PAGE_SLOT = /(?:^|-)(?:card|panel|tile|stat|section|column)(?:-|$)/
const FLOATING_ELEMENT =
  /(?:Content|Popup|Positioner|Popover|Tooltip|Toast|Toaster|Menu|Dialog|Drawer|Sheet|Floating|Command|Palette|Viewport)$/
const FLOATING_FILE =
  /(?:^|-)(?:popover|menu|menus|menubar|select|combobox|autocomplete|tooltip|toast|toaster|dialog|drawer|sheet|command|palette|date-picker|hover-card|floating|lightbox|skip-link)(?:-|$)/

function base(utility) {
  return utility.replace(/^!|!$/g, "").replace(/\/[\w.]+$/, "")
}

function owningElement(node) {
  let parent = node.parent
  while (parent && parent.type !== "JSXAttribute") {
    if (parent.type === "JSXElement" || parent.type === "Program" || parent.type === "VariableDeclarator") return null
    parent = parent.parent
  }
  return parent?.parent?.type === "JSXOpeningElement" ? parent.parent : null
}

function slotOf(opening) {
  const value = attribute(opening, "data-slot")?.value
  return value?.type === "Literal" && typeof value.value === "string" ? value.value : ""
}

function fileStem(context) {
  const name = context.filename ?? context.getFilename?.() ?? ""
  return (name.split(/[\\/]/).pop() ?? "").replace(/\.[cm]?[jt]sx?$/, "")
}

const floatingElevation = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Floating elevation (shadow-floating, surface-floating, bg-floating, backdrop-floating) is for what floats above the page; cards, panels, stat tiles and page sections take shadow-surface.",
    },
    schema: [
      {
        type: "object",
        properties: {
          components: { type: "array", items: { type: "string" } },
          files: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      inPage:
        "{{className}} on an in-page surface ({{why}}): cards, panels, stat tiles and page sections take shadow-surface. Floating elevation is for popovers, menus, list popups, toasts, dialogs and drawers, tooltips, Floating bars and command palettes.",
      unplaced:
        "{{className}} is floating elevation, for popovers, menus, list popups, toasts, dialogs and drawers, tooltips, Floating bars and command palettes; an in-page surface takes shadow-surface. If this element floats, place it (fixed, absolute, sticky, a z-popover, z-toast, z-overlay or z-sticky layer) or render it in a floating part, or disable this rule on the line before with the reason.",
    },
  },
  create(context) {
    const options = context.options[0] ?? {}
    const components = new Set(options.components ?? [])
    const stem = fileStem(context)
    const floatingFile =
      FLOATING_FILE.test(stem) || (options.files ?? []).some((pattern) => new RegExp(pattern).test(stem))
    const check = (node, text) => {
      const classes = text.match(/[^\s"'`]+/g) ?? []
      const parts = classes.map((className) => ({ className, ...splitVariants(className) }))
      const found = parts.find(
        (part) => FLOATING_UTILITIES.has(base(part.utility)) && !part.variants.some((variant) => LIFTED.test(variant)),
      )
      if (!found) return
      const opening = owningElement(node)
      const name = opening ? elementName(opening.name) : ""
      const slot = opening ? slotOf(opening) : ""
      const inPageClass = parts.find((part) => IN_PAGE_CLASSES.has(base(part.utility)))
      const why = inPageClass
        ? `with ${inPageClass.className}`
        : /^Card(?:[A-Z]\w*)?$/.test(name)
          ? `a ${name}`
          : IN_PAGE_SLOT.test(slot)
            ? `data-slot="${slot}"`
            : ""
      if (why !== "") {
        context.report({ node, messageId: "inPage", data: { className: found.className, why } })
        return
      }
      const placed = parts.some((part) => PLACED.has(base(part.utility)))
      if (placed || floatingFile || FLOATING_ELEMENT.test(name) || components.has(name)) return
      context.report({ node, messageId: "unplaced", data: { className: found.className } })
    }
    return {
      Literal(node) {
        if (typeof node.value === "string" && inClassContext(node, CLASS_FUNCTION_SET)) check(node, node.value)
      },
      TemplateLiteral(node) {
        if (inClassContext(node, CLASS_FUNCTION_SET))
          check(node, node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join(" "))
      },
    }
  },
}

export { floatingElevation }
