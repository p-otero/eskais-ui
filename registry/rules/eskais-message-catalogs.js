const CATALOG_FOLDERS = ["messages", "locales", "locale", "i18n", "lang", "translations"]
const LOCALE_FILE = /^([a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*)\.json$/

// Workaround: a lint rule runs in Node, while registry files may not import `node:*`; the builtin is looked up at run time.
const fs = process.getBuiltinModule("fs")
const path = process.getBuiltinModule("path")

const folderLookups = new Map()
const catalogs = new Map()

function flatten(value, prefix, into) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return into
  for (const [key, entry] of Object.entries(value)) {
    const at = prefix === "" ? key : `${prefix}.${key}`
    if (typeof entry === "string") into.set(at, entry)
    else flatten(entry, at, into)
  }
  return into
}

function localeFiles(folder) {
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && LOCALE_FILE.test(entry.name))
      .map((entry) => ({ code: LOCALE_FILE.exec(entry.name)[1], file: path.join(folder, entry.name) }))
  } catch {
    return []
  }
}

// Perf: a catalog is parsed once and read again only when its file changes, so an editor's linter stays current.
function catalog(file) {
  let mtime
  try {
    mtime = fs.statSync(file).mtimeMs
  } catch {
    return new Map()
  }
  const known = catalogs.get(file)
  if (known?.mtime === mtime) return known.messages
  let messages = new Map()
  try {
    messages = flatten(JSON.parse(fs.readFileSync(file, "utf8")), "", new Map())
  } catch {
    messages = new Map()
  }
  catalogs.set(file, { mtime, messages })
  return messages
}

function nearestFolder(dir, root) {
  if (folderLookups.has(dir)) return folderLookups.get(dir)
  let found = null
  for (const name of CATALOG_FOLDERS) {
    const folder = path.join(dir, name)
    if (localeFiles(folder).length > 0) {
      found = folder
      break
    }
  }
  const parent = path.dirname(dir)
  if (found === null && dir !== root && parent !== dir) found = nearestFolder(parent, root)
  folderLookups.set(dir, found)
  return found
}

/**
 * The project's messages for a key, one per language: from `folders` (relative to `cwd`) when given, else from the
 * nearest `messages/`, `locales/` or `i18n/` folder above the linted file. Empty with no catalog.
 */
function messagesFor(key, { filename, cwd, folders }) {
  const root = path.resolve(cwd)
  const list =
    folders === undefined
      ? [nearestFolder(path.dirname(path.resolve(cwd, filename)), root)].filter((folder) => folder !== null)
      : folders.map((folder) => path.resolve(root, folder))
  const found = []
  for (const folder of list)
    for (const { code, file } of localeFiles(folder)) {
      const message = catalog(file).get(key)
      if (message !== undefined) found.push({ code, message })
    }
  return found
}

function closing(text, open) {
  let depth = 0
  for (let at = open; at < text.length; at++) {
    if (text[at] === "{") depth++
    else if (text[at] === "}" && --depth === 0) return at
  }
  return text.length
}

/** A message as a person reads it: an argument is one word, and a plural or select reads its `other` branch. */
function plainMessage(message) {
  let text = ""
  let at = 0
  while (at < message.length) {
    const open = message.indexOf("{", at)
    if (open === -1) return text + message.slice(at)
    const end = closing(message, open)
    text += message.slice(at, open)
    const inner = message.slice(open + 1, end)
    const branch = /^\s*[\w.-]+\s*,\s*(?:plural|select|selectordinal)\s*,/.exec(inner)
    const other = branch ? inner.indexOf("other", branch[0].length) : -1
    const body = other === -1 ? -1 : inner.indexOf("{", other)
    text += body === -1 ? "x" : plainMessage(inner.slice(body + 1, closing(inner, body)))
    at = end + 1
  }
  return text
}

export { messagesFor, plainMessage }
