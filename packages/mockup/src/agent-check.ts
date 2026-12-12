import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { pathToFileURL } from "node:url"

export const DESTRUCTIVE_WORDS = [
  "delete",
  "remove",
  "discard",
  "erase",
  "revoke",
  "destroy",
  "purge",
  "wipe",
  "uninstall",
  "eliminar",
  "borrar",
  "quitar",
  "descartar",
  "revocar",
  "destruir",
  "vaciar",
  "desinstalar",
]

/** The variable the agent page keeps its bridge in. */
export const AGENT_GLOBAL = "__eskaisMockupAgent"

export type AgentFinding = {
  kind: "unbound" | "unnamed" | "unconfirmed"
  control: string
}

export type AgentAudit = {
  findings: AgentFinding[]
  components: number
  controls: number
}

type PageAudit = AgentAudit | { error: string }

const BROWSER_NAMES = [
  "google-chrome",
  "google-chrome-stable",
  "chromium",
  "chromium-browser",
  "microsoft-edge",
  "msedge",
]

/** Chrome, Chromium or Edge: ESKAIS_MOCKUP_BROWSER or CHROME_PATH, then where each installs, then the PATH. */
export function findBrowser(
  env: Record<string, string | undefined> = process.env,
  platform = process.platform,
): string | null {
  for (const configured of [env["ESKAIS_MOCKUP_BROWSER"], env["CHROME_PATH"]]) {
    if (configured !== undefined && configured !== "" && existsSync(configured)) return configured
  }
  const installed =
    platform === "win32"
      ? [env["PROGRAMFILES"], env["PROGRAMFILES(X86)"], env["LOCALAPPDATA"]].flatMap((root) =>
          root === undefined
            ? []
            : [
                join(root, "Google", "Chrome", "Application", "chrome.exe"),
                join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
                join(root, "Chromium", "Application", "chrome.exe"),
              ],
        )
      : platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          ]
        : []
  const onPath = (env["PATH"] ?? "")
    .split(delimiter)
    .filter(Boolean)
    .flatMap((dir) => BROWSER_NAMES.map((name) => join(dir, platform === "win32" ? `${name}.exe` : name)))
  return [...installed, ...onPath].find((path) => existsSync(path)) ?? null
}

/** Imports the bridge before the screen mounts, so it hears every component as it's made. */
export function agentEntrySource(hasWrapper: boolean, state?: string): string {
  const screen = state === undefined ? `<Screen />` : `<Screen {...states[${JSON.stringify(state)}]} />`
  return [
    `import { createAgent } from "@ui-sdk/react/agent"`,
    `import { createRoot } from "react-dom/client"`,
    `import Screen from "./screen"`,
    ...(state === undefined ? [] : [`import { states } from "./fixtures"`]),
    ...(hasWrapper ? [`import Wrapper from "../wrapper"`] : []),
    ``,
    `Object.defineProperty(globalThis, ${JSON.stringify(AGENT_GLOBAL)}, { value: createAgent() })`,
    `const root = document.getElementById("root")`,
    `if (root === null) throw new Error("the mockup page has no #root element")`,
    hasWrapper ? `createRoot(root).render(<Wrapper>${screen}</Wrapper>)` : `createRoot(root).render(${screen})`,
    ``,
  ].join("\n")
}

// Spec: the bridge leaves out of its snapshot every component with a part inside data-agent-hidden, so a control is
// in the agent tree when hiding it takes a component out.
/* oxlint-disable unicorn/consistent-function-scoping -- it runs in the page from its own source, so its helpers stay inside it */
async function auditPage(global: string, words: string[]): Promise<PageAudit> {
  type Snapshot = {
    ref: string
    component: string
    label?: string
    offPage?: boolean
    more?: number
  }[]
  const agent = (globalThis as Record<string, unknown>)[global] as { snapshot: () => Snapshot } | undefined
  if (agent === undefined) return { error: "the page created no agent bridge" }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  const pause = () => new Promise((resolve) => setTimeout(resolve, 25))
  const live = () => agent.snapshot().filter((entry) => entry.offPage !== true)
  const size = () => live().reduce((total, entry) => total + (entry.component === "more" ? (entry.more ?? 0) : 1), 0)
  const operable = [
    "button",
    "input:not([type=hidden])",
    "select",
    "textarea",
    "[contenteditable]:not([contenteditable=false])",
    ...[
      "button",
      "checkbox",
      "combobox",
      "menuitem",
      "menuitemcheckbox",
      "menuitemradio",
      "option",
      "radio",
      "slider",
      "spinbutton",
      "switch",
      "tab",
      "textbox",
      "treeitem",
    ].map((role) => `[role=${role}]`),
  ].join(",")
  const away = "[data-agent-hidden],[aria-hidden=true],[inert]"
  const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"
  const disabled = (el: Element) => el.matches(":disabled") || el.closest("[aria-disabled=true]") !== null
  const text = (el: Element) => (el.textContent ?? "").replaceAll(/\s+/g, " ").trim()
  const name = (el: Element) => {
    const labelledBy = el.getAttribute("aria-labelledby")
    if (labelledBy !== null) {
      const joined = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .map((label) => (label === null ? "" : text(label)))
        .join(" ")
        .trim()
      if (joined !== "") return joined
    }
    const label = el.getAttribute("aria-label")?.trim()
    if (label) return label
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      const labels = [...(el.labels ?? [])].map(text).join(" ").trim()
      if (labels !== "") return labels
      if (el instanceof HTMLInputElement && ["button", "submit", "reset"].includes(el.type)) return el.value
      return el.getAttribute("title")?.trim() ?? el.getAttribute("placeholder")?.trim() ?? ""
    }
    const own = text(el) || [...el.querySelectorAll("img[alt]")].map((img) => img.getAttribute("alt")).join(" ")
    return own.trim() || el.getAttribute("title")?.trim() || ""
  }
  const describe = (el: Element) => {
    const role = el.getAttribute("role")
    const slot = el.getAttribute("data-slot")
    const called = name(el)
    const tag = `<${el.tagName.toLowerCase()}${role === null ? "" : ` role="${role}"`}${slot === null ? "" : ` data-slot="${slot}"`}>`
    return called === "" ? tag : `${tag} "${called.slice(0, 60)}"`
  }
  const read = () => `${String(size())} ${String(document.querySelectorAll(operable).length)}`
  let previous = ""
  for (let steady = 0, waited = 0; steady < 10 && waited < 400; waited++) {
    // oxlint-disable-next-line no-await-in-loop -- waits until the screen has stopped mounting for a quarter second
    await pause()
    const now = read()
    steady = now === previous ? steady + 1 : 0
    previous = now
  }
  const controls = [...document.querySelectorAll(operable)].filter(
    (el) => shown(el) && !disabled(el) && el.closest(away) === null,
  )
  const findings: AgentFinding[] = []
  const owned = async (el: Element) => {
    await settle()
    const before = size()
    el.setAttribute("data-agent-hidden", "")
    await settle()
    const smaller = size() < before
    el.removeAttribute("data-agent-hidden")
    await settle()
    return smaller
  }
  for (const el of controls) {
    // oxlint-disable-next-line no-await-in-loop -- each probe changes the page the next one reads
    const bound = await owned(el)
    if (!bound) findings.push({ kind: "unbound", control: describe(el) })
    if (name(el) === "" && !bound) findings.push({ kind: "unnamed", control: describe(el) })
    const verb = name(el)
      .split(/[^\p{L}]+/u)
      .find(Boolean)
      ?.toLowerCase()
    const destructive =
      el.getAttribute("data-variant") === "destructive" || (verb !== undefined && words.includes(verb))
    const opensSomething = el.hasAttribute("aria-haspopup")
    if (destructive && !opensSomething && el.closest("[data-agent-confirm]") === null) {
      findings.push({ kind: "unconfirmed", control: describe(el) })
    }
  }
  for (const entry of live()) {
    if (entry.component !== "more" && (entry.label ?? "").trim() === "") {
      findings.push({
        kind: "unnamed",
        control: `The ${entry.component} ${entry.ref}`,
      })
    }
  }
  return { findings, components: size(), controls: controls.length }
}
/* oxlint-enable unicorn/consistent-function-scoping */

type CdpMessage = {
  id?: number
  method?: string
  params?: Record<string, unknown>
  result?: unknown
  error?: { message: string }
}

class Cdp {
  private next = 0
  private readonly waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  private readonly listeners = new Set<(message: CdpMessage) => void>()
  readonly closed: Promise<void>

  constructor(private readonly socket: WebSocket) {
    socket.addEventListener("message", (event: MessageEvent) => {
      const message = JSON.parse(String(event.data)) as CdpMessage
      if (message.id !== undefined) {
        const pending = this.waiting.get(message.id)
        this.waiting.delete(message.id)
        if (message.error === undefined) pending?.resolve(message.result)
        else pending?.reject(new Error(message.error.message))
        return
      }
      for (const listener of this.listeners) listener(message)
    })
    this.closed = new Promise((resolve) => {
      socket.addEventListener("close", () => {
        for (const pending of this.waiting.values()) pending.reject(new Error("the browser closed the connection"))
        this.waiting.clear()
        resolve()
      })
    })
  }

  static open(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url)
      socket.addEventListener("open", () => resolve(new Cdp(socket)))
      socket.addEventListener("error", () => reject(new Error(`could not connect to ${url}`)))
    })
  }

  send<T>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
    const id = ++this.next
    this.socket.send(
      JSON.stringify({
        id,
        method,
        params,
        ...(sessionId === undefined ? {} : { sessionId }),
      }),
    )
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve: (value) => resolve(value as T), reject })
    })
  }

  once(method: string): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      const listener = (message: CdpMessage) => {
        if (message.method !== method) return
        this.listeners.delete(listener)
        resolve(message.params ?? {})
      }
      this.listeners.add(listener)
    })
  }

  close() {
    this.socket.close()
  }
}

function devtoolsUrl(browser: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = ""
    browser.stderr?.on("data", (chunk: Buffer) => {
      output += chunk.toString()
      const url = /DevTools listening on (ws:\/\/\S+)/.exec(output)?.[1]
      if (url !== undefined) resolve(url)
    })
    browser.on("error", reject)
    browser.on("exit", (code) => reject(new Error(`the browser exited (${String(code)}) before it opened DevTools`)))
  })
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms / 1000}s`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/** Opens each page in a headless browser and audits what its agent bridge sees. */
export async function auditPages(browserPath: string, pages: string[], timeout = 60_000): Promise<AgentAudit[]> {
  if (typeof WebSocket === "undefined") throw new Error("this runtime has no WebSocket to drive the browser")
  sweepProfiles()
  const profile = mkdtempSync(join(tmpdir(), PROFILE_PREFIX))
  const browser = spawn(
    browserPath,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-breakpad",
      "--disable-crash-reporter",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--disable-gpu",
      "--window-size=1280,900",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  )
  let cdp: Cdp | undefined
  try {
    cdp = await withTimeout(
      Cdp.open(await withTimeout(devtoolsUrl(browser), timeout, "starting the browser")),
      timeout,
      "connecting to the browser",
    )
    const audits: AgentAudit[] = []
    for (const page of pages) {
      // oxlint-disable-next-line no-await-in-loop -- one tab at a time keeps the audit's timers honest
      audits.push(await withTimeout(auditOne(cdp, page), timeout, `auditing ${page}`))
    }
    return audits
  } finally {
    await closeBrowser(browser, cdp)
    await removeProfile(browser, profile)
  }
}

async function closeBrowser(browser: ChildProcess, cdp: Cdp | undefined) {
  // Spec: the browser's helper processes inherit its stderr and can outlive it; an open pipe keeps this process alive.
  browser.stderr?.destroy()
  browser.unref()
  if (cdp === undefined) {
    browser.kill()
    return
  }
  void cdp.send("Browser.close").catch(() => undefined)
  await withTimeout(cdp.closed, 3000, "closing the browser").catch(() => browser.kill())
  cdp.close()
}

const PROFILE_PREFIX = "eskais-mockup-browser-"

// Workaround: on Windows the browser's profile folder stays locked for a few seconds after the browser closes. A run
// tries for a second, and the next one removes what an earlier run left behind.
async function removeProfile(browser: ChildProcess, profile: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      rmSync(profile, { recursive: true, force: true })
      return
    } catch {
      if (attempt === 0) browser.kill()
      // oxlint-disable-next-line no-await-in-loop -- waits for the browser's processes to let go of the profile
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
}

function sweepProfiles(now = Date.now()) {
  const root = tmpdir()
  for (const name of readdirSync(root).filter((entry) => entry.startsWith(PROFILE_PREFIX))) {
    const path = join(root, name)
    try {
      if (now - statSync(path).mtimeMs > 10 * 60_000) rmSync(path, { recursive: true, force: true })
    } catch {
      continue
    }
  }
}

async function auditOne(cdp: Cdp, page: string): Promise<AgentAudit> {
  const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" })
  const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true })
  try {
    await cdp.send("Page.enable", {}, sessionId)
    const loaded = cdp.once("Page.loadEventFired")
    await cdp.send("Page.navigate", { url: pathToFileURL(page).href }, sessionId)
    await loaded
    const expression = `(${auditPage.toString()})(${JSON.stringify(AGENT_GLOBAL)}, ${JSON.stringify(DESTRUCTIVE_WORDS)})`
    const evaluated = await cdp.send<{
      result: { value?: PageAudit }
      exceptionDetails?: { text: string }
    }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId)
    const value = evaluated.result.value
    if (evaluated.exceptionDetails !== undefined || value === undefined) {
      throw new Error(evaluated.exceptionDetails?.text ?? "the audit returned nothing")
    }
    if ("error" in value) throw new Error(value.error)
    return value
  } finally {
    await cdp.send("Target.closeTarget", { targetId })
  }
}

export function findingMessage(finding: AgentFinding): string {
  if (finding.kind === "unbound") {
    return `${finding.control} isn't in the agent tree: agents can't see or operate it. Use the registry component (Button, Input, Select, Textarea, Checkbox…)`
  }
  if (finding.kind === "unnamed") {
    return `${finding.control} has no accessible name, so an agent can't find it: give it a label, aria-label or text`
  }
  return `${finding.control} is destructive and has no data-agent-confirm, so an agent runs it without asking: add data-agent-confirm="<what it does>", or use ConfirmDialog or ConfirmButton`
}
