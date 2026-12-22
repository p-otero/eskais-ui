import {
  appSdkImports,
  applyEdits,
  argumentsAt,
  closing,
  codeOnly,
  lineAt,
  propertiesAt,
  rewriteImports,
  rootEntry,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

const testingEntry = `${rootEntry}/testing`
const defineApp = { name: "defineApp", entry: rootEntry, type: false }
const createAppTest = { name: "createAppTest", entry: testingEntry, type: false }

const toApp = { audit: "audit" } as const

// Spec: 0.13 has no place for these: who is signed in comes from `user` or the app's `me`, approvals are the backend's.
const Dropped = { session: "session", approvals: "approvals" } as const
const droppedNotes: Readonly<Record<string, string>> = {
  [Dropped.session]:
    "DataLayer's session is gone: pass the signed-in person as `user`, or give defineApp `me: () => api.me()` and pass nothing.",
  [Dropped.approvals]:
    "approvals are the backend's now: a call that waits answers 202 with its reason, and `run` resolves `ActionFailure.pending`. Delete them.",
}
const DataLayerProp = { app: "app", locales: "locales" } as const

type Attribute = { name: string; start: number; end: number; value: string | undefined }

function attributesAt(
  source: string,
  code: string,
  start: number,
): { attributes: Attribute[]; spreads: { start: number; text: string }[]; end: number } {
  const attributes: Attribute[] = []
  const spreads: { start: number; text: string }[] = []
  let at = start + 1
  while (at < code.length && /[\w.$]/u.test(code[at] ?? "")) at += 1
  while (at < code.length) {
    const char = code[at] ?? ""
    if (char === ">" || (char === "/" && code[at + 1] === ">")) return { attributes, spreads, end: at }
    if (char === "{") {
      const close = closing(code, at)
      spreads.push({ start: at, text: code.slice(at, close + 1) })
      at = close + 1
      continue
    }
    const name = /^[\w-]+/u.exec(code.slice(at))?.[0]
    if (name === undefined) {
      at += 1
      continue
    }
    const from = at
    at += name.length
    if (code[at] !== "=") {
      attributes.push({ name, start: from, end: at, value: undefined })
      continue
    }
    const open = at + 1
    const close = code[open] === "{" ? closing(code, open) : code.indexOf(source[open] ?? '"', open + 1)
    attributes.push({ name, start: from, end: close + 1, value: source.slice(open + 1, close).trim() })
    at = close + 1
  }
  return { attributes, spreads, end: at }
}

function appText(entries: readonly (readonly [string, string])[]) {
  if (entries.length === 0) return "defineApp()"
  const fields = entries.map(([key, value]) => `${key}: ${value}`)
  return `defineApp({ ${fields.join(", ")} })`
}

const topLevelDeclaration = /^(?:export\s+)?(?:const|let|var|function|class)\s+([\w$]+)/gmu

function statementStart(code: string, at: number): number {
  let start = 0
  for (const match of code.slice(0, at).matchAll(/^(?=[\w$@])/gmu)) start = match.index
  return start
}

// Spec: the app is declared just before the statement that renders it, so it reads only what's declared above.
function namesBefore(source: string, code: string, at: number): Set<string> {
  const names = new Set<string>()
  for (const match of code.slice(0, at).matchAll(topLevelDeclaration)) names.add(match[1] ?? "")
  for (const match of source.matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}/gu))
    for (const part of (match[1] ?? "").split(",")) {
      const name = /([\w$]+)\s*$/u.exec(part.trim())?.[1]
      if (name !== undefined) names.add(name)
    }
  for (const match of source.matchAll(/\bimport\s+(?:\*\s+as\s+)?([\w$]+)\s+from\b/gu)) names.add(match[1] ?? "")
  return names
}

const rootOf = (value: string) => /^([\w$]+)(?:\??\.[\w$]+)*$/u.exec(value.trim())?.[1]

const functionValue = /^(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::[^=]+)?=>|^(?:async\s+)?function\b/u
const permissionsNote =
  "defineApp's `permissions` is an `as const` object of the names the app uses now, `permissions: Permission`, not a function of the user: the names a person holds come from `user.permissions`, as `GET /me` sends them. Give it `me: () => api.me()`, or write `defineApp<Me>({ … })`, for its user's type."

const tokenNote =
  "createSession takes no `token`: give the browser's to `defineApp({ token })` (`me({ token })` gets it too), and a server's request's to `app.as(user, { token })`."

const appNames = ["app", "layerApp"]
const renderNote =
  "defineApp here makes a new app on every render: declare it once at module scope, and give the DataLayer the signed-in person as `user`."

const uses = (code: string, name: string) =>
  [...code.matchAll(new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, "gu"))].length

// Spec: a name used only in what the rewrite dropped (`createAppTest({ session: createSession(…) })`) leaves its import.
function orphaned(imported: ReadonlySet<string>, before: string, after: string): string[] {
  return [...imported].filter((name) => uses(after, name) === 1 && uses(before, name) > 1)
}

/**
 * Step 2 of the 0.13 migration: `<DataLayer audit>` and `createAppTest({ audit })` become `defineApp({ … })`, and
 * their `session` and `approvals` are listed; `defineLocales`, `defineApp`'s `nav` and `i18n`, `navPage(app)`, an app test's `with` and
 * the `Register` augmentation are listed.
 */
export function migrateApp(source: string): { source: string; notes: MigrationNote[] } {
  const declarations = appSdkImports(source)
  const imported = new Set(declarations.flatMap((declaration) => declaration.names.map((name) => name.alias)))
  if (imported.size === 0) return { source, notes: [] }
  const code = codeOnly(source)
  const edits: Edit[] = []
  const notes: MigrationNote[] = []
  const note = (at: number, message: string) => notes.push({ line: lineAt(source, at), message })
  let usesApp = false
  let movesTest = false
  const hoisted = new Set<string>()

  if (imported.has("DataLayer"))
    for (const match of code.matchAll(/<DataLayer\b/gu)) {
      const { attributes, spreads } = attributesAt(source, code, match.index)
      for (const spread of spreads)
        if (/\b(?:session|approvals|locales)\b/u.test(spread.text))
          note(
            spread.start,
            "DataLayer's spread props: `locales` are the app's, in `defineApp({ … })`; `session` is `user`; approvals are the backend's.",
          )
      for (const attribute of attributes)
        if (attribute.name in droppedNotes) note(attribute.start, droppedNotes[attribute.name] ?? "")
      const moved = attributes.filter((attribute) => attribute.name === toApp.audit)
      const locales = attributes.find((attribute) => attribute.name === DataLayerProp.locales)
      if (locales !== undefined)
        note(locales.start, "DataLayer's locales: give defineApp the languages, the default first, as `locales`.")
      if (moved.length === 0) continue
      if (attributes.some((attribute) => attribute.name === DataLayerProp.app)) {
        note(match.index, "DataLayer has both an app and an audit: move the audit into the app's `audit`.")
        continue
      }
      const [first, ...rest] = moved
      if (first === undefined) continue
      const entries = moved.map((attribute) => [attribute.name, attribute.value ?? "true"] as const)
      const text = appText(entries)
      const statement = statementStart(code, match.index)
      const outer = namesBefore(source, code, statement)
      const free = appNames.find(
        (name) => !hoisted.has(name) && !new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, "u").test(code),
      )
      const hoistable = free !== undefined && entries.every(([, value]) => outer.has(rootOf(value) ?? "\0"))
      if (hoistable) {
        hoisted.add(free)
        edits.push({ start: statement, end: statement, text: `const ${free} = ${text}\n\n` })
      } else note(first.start, renderNote)
      edits.push({ start: first.start, end: first.end, text: `app={${hoistable ? free : text}}` })
      for (const attribute of rest) {
        const before = /\s*$/u.exec(source.slice(0, attribute.start))?.[0].length ?? 0
        edits.push({ start: attribute.start - before, end: attribute.end, text: "" })
      }
      usesApp = true
    }

  if (imported.has("createSession"))
    for (const match of code.matchAll(/(?<![\w$.])createSession\s*\(\s*\{/gu)) {
      const brace = match.index + match[0].length - 1
      const token = propertiesAt(source, code, brace)?.properties.find((property) => property.key === "token")
      if (token !== undefined) note(token.start, tokenNote)
    }

  const oldTest = declarations.some(
    (declaration) =>
      declaration.entry === `${rootEntry}/react` && declaration.names.some((name) => name.name === "createAppTest"),
  )
  if (oldTest)
    for (const match of code.matchAll(/(?<![\w$.])createAppTest\s*\(/gu)) {
      const open = match.index + match[0].length - 1
      const call = argumentsAt(source, code, open)
      if (call === undefined) continue
      movesTest = true
      const [given] = call.args
      const brace = given === undefined ? -1 : code.indexOf("{", open)
      if (given !== undefined && !given.startsWith("{")) {
        note(match.index, "createAppTest takes the app first: `createAppTest(app, { as: user })`.")
        continue
      }
      const literal = brace === -1 ? undefined : propertiesAt(source, code, brace)
      const properties = literal?.properties ?? []
      const toMove = properties.filter((property) => property.key !== undefined && property.key in toApp)
      for (const property of properties)
        if (property.key !== undefined && property.key in droppedNotes)
          note(match.index, droppedNotes[property.key] ?? "")
      const kept = properties.filter(
        (property) => !toMove.includes(property) && !(property.key !== undefined && property.key in droppedNotes),
      )
      const entries = toMove.map((property) => [property.key ?? "", property.value] as const)
      const options = kept.length === 0 ? "" : `, { ${kept.map((property) => property.text).join(", ")} }`
      edits.push({ start: open + 1, end: call.end - 1, text: `${appText(entries)}${options}` })
      usesApp = true
    }
  if (movesTest)
    for (const match of code.matchAll(/\.with\(\s*\{/gu))
      note(match.index, "An app test's `with({ session })` is `test.as(user)`, the user carrying its `permissions`.")

  if (imported.has("defineLocales"))
    for (const match of code.matchAll(/(?<![\w$.])defineLocales\s*\(/gu))
      note(
        match.index,
        "defineLocales is gone: give defineApp `locales` (the default first) and `localeChoice` (detect, persist, onChange).",
      )

  if (imported.has("defineApp"))
    for (const match of code.matchAll(/(?<![\w$.])defineApp\s*\(\s*\{/gu)) {
      const brace = code.indexOf("{", match.index)
      for (const property of propertiesAt(source, code, brace)?.properties ?? []) {
        if (property.key === "nav")
          note(
            match.index,
            "defineApp's nav: pass the nav where it's drawn (`navPage(nav, { app })`, `checkApp(app, { nav })`).",
          )
        if (property.key === "i18n") note(match.index, "defineApp's i18n: give it `locales`, the default first.")
        if (property.key === "permissions" && functionValue.test(property.value)) note(property.start, permissionsNote)
      }
    }

  if (imported.has("navPage"))
    for (const match of code.matchAll(/(?<![\w$.])navPage\s*\(/gu)) {
      const call = argumentsAt(source, code, match.index + match[0].length - 1)
      if (call?.args[0] !== undefined && /app/iu.test(call.args[0]))
        note(match.index, "navPage takes the nav: `navPage(nav, { app, … })`.")
    }

  for (const match of source.matchAll(/declare\s+module\s+["']@eskais\/app-sdk["']/gu))
    note(
      match.index,
      "`Register` now takes `permissions: typeof Permission` (the `as const` names `GET /me` sends) and `user`, which type `has` and `can`: rewrite it.",
    )

  if (edits.length === 0) return { source, notes }
  const rewritten = applyEdits(source, edits).replaceAll(/<DataLayer\s+>/gu, "<DataLayer>")
  const removed = new Set([...(movesTest ? ["createAppTest"] : []), ...orphaned(imported, code, codeOnly(rewritten))])
  const added = [...(usesApp ? [defineApp] : []), ...(movesTest ? [createAppTest] : [])]
  return { source: rewriteImports(rewritten, removed, added), notes }
}
