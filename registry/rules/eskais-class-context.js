function elementName(name) {
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") return name.property.name
  return ""
}

function attribute(opening, name) {
  return opening.attributes.find((attr) => attr.type === "JSXAttribute" && attr.name.name === name)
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

const CLASS_FUNCTIONS = ["cn", "cx", "clsx", "cva", "tv", "twMerge", "twJoin", "classNames", "cnState"]
const CLASS_NAME = /(?:^class|className|ClassName|classes|Classes)$/
const CLASS_FUNCTION_SET = new Set(CLASS_FUNCTIONS)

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

export { attribute, CLASS_FUNCTION_SET, CLASS_FUNCTIONS, elementName, inClassContext, splitVariants }
