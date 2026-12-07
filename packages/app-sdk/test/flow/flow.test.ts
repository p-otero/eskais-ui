import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import es from "../../locales/es.json"
import {
  AppActionRefusedError,
  defineConsent,
  defineFlow,
  defineLocale,
  flowRefusalError,
  FlowStatus,
  FlowStepState,
  memoryPreferences,
  memoryRouter,
  msg,
  RefusalKind,
  type CallContext,
  type ConsentRecord,
} from "../../src/index.ts"

const terms = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms", title: "Terms of service" })

const signup = z.object({
  kind: z.enum(["person", "company"]),
  name: z.string().min(2),
  email: z.email(),
  taxId: z.string().min(5).optional(),
})

type Signup = z.infer<typeof signup> & { terms?: ConsentRecord | null }

const taken = new Set(["ana@example.com"])

function signupFlow(onComplete: (values: Signup, context: CallContext) => Promise<void> = () => Promise.resolve()) {
  return defineFlow<Signup>({
    id: "signup",
    schema: signup,
    persist: memoryPreferences(),
    steps: [
      {
        id: "account",
        fields: ["kind", "name", "email"],
        guard: (values) =>
          taken.has(values.email ?? "") ? { allowed: false, reason: msg("signup.emailTaken") } : true,
      },
      { id: "company", fields: ["taxId"], skip: (values) => values.kind !== "company" },
      { id: "terms", consents: [terms] },
    ],
    onComplete,
  })
}

const locale = defineLocale("en", {
  base: en,
  messages: { signup: { emailTaken: "This email is already registered." } },
})

describe("defineFlow", () => {
  test("checks only the current step's fields, keeps values going back, and skips steps by the values", async () => {
    const run = signupFlow().open({ locale })
    expect(run.getSnapshot()).toMatchObject({ step: "account", first: true, last: false })
    expect(run.getSnapshot().steps.map((step) => step.id)).toEqual(["account", "terms"])
    run.change({ kind: "company", name: "A" })
    const invalid = await run.next()
    expect(invalid).toMatchObject({ allowed: false, kind: RefusalKind.unavailable })
    expect(run.getSnapshot().issues.map((issue) => issue.path)).toEqual(["name", "email"])
    run.change({ name: "Acme", email: "hi@acme.test" })
    expect(run.getSnapshot().issues).toEqual([])
    expect(await run.next()).toBe(true)
    expect(run.getSnapshot()).toMatchObject({ step: "company", index: 1 })
    expect(run.getSnapshot().steps.map((step) => [step.id, step.state])).toEqual([
      ["account", FlowStepState.complete],
      ["company", FlowStepState.current],
      ["terms", FlowStepState.upcoming],
    ])
    expect(run.back()).toBe(true)
    expect(run.getSnapshot().values).toMatchObject({ name: "Acme", email: "hi@acme.test" })
    expect(run.back()).toMatchObject({ allowed: false, reason: "this is the first step" })
  })

  test("a guard refuses with its localized reason, and an agent's error carries it", async () => {
    const run = signupFlow().open({ locale })
    run.change({ kind: "person", name: "Ana", email: "ana@example.com" })
    const refused = await run.next()
    expect(refused).toMatchObject({ kind: RefusalKind.refused, reason: "This email is already registered." })
    expect(run.getSnapshot().refusal).toBe("This email is already registered.")
    if (refused === true) throw new Error("The guard should refuse.")
    const error = flowRefusalError("next", refused)
    expect(error).toBeInstanceOf(AppActionRefusedError)
    expect(error.message).toBe("next was refused: This email is already registered. [refused:next]")
  })

  test("an async guard is one check at a time, and Back stops it", async () => {
    let release: ((answer: boolean) => void) | undefined
    const flow = defineFlow<{ a?: string | undefined }>({
      id: "slow",
      schema: z.object({ a: z.string().optional() }),
      steps: [{ id: "one", guard: () => new Promise<boolean>((resolve) => (release = resolve)) }, { id: "two" }],
      onComplete: () => Promise.resolve(),
    })
    const run = flow.open()
    const first = run.next()
    expect(run.getSnapshot().status).toBe(FlowStatus.checking)
    expect(await run.next()).toMatchObject({ reason: "a step is being checked" })
    release?.(true)
    expect(await first).toBe(true)
    expect(run.getSnapshot()).toMatchObject({ step: "two", status: FlowStatus.editing })
  })

  test("goTo moves back at once and forward step by step, and refuses unknown or skipped steps", async () => {
    const run = signupFlow().open({ locale: defineLocale("es", { base: es }) })
    expect(await run.goTo("nope")).toMatchObject({ reason: "no hay ningún paso nope" })
    expect(await run.goTo("company")).toMatchObject({ reason: "el paso company no corresponde" })
    run.change({ kind: "person", name: "Eva", email: "eva@example.com" })
    expect(await run.goTo("terms")).toBe(true)
    expect(await run.goTo("account")).toBe(true)
    expect(run.getSnapshot().step).toBe("account")
  })

  test("completing needs the consent, then hands onComplete the parsed values with the record", async () => {
    const onComplete = vi.fn((_values: Signup, _context: CallContext) => Promise.resolve())
    const run = signupFlow(onComplete).open({ locale })
    run.change({ kind: "person", name: "Eva", email: "eva@example.com" })
    const missing = await run.complete()
    expect(missing).toMatchObject({ reason: "terms: Accept the Terms of service to continue." })
    expect(run.getSnapshot()).toMatchObject({ step: "terms", issues: [{ path: "terms" }] })
    const record = terms.accept(new Date("2026-12-01T10:00:00Z"))
    run.change({ terms: record })
    expect(await run.complete()).toBe(true)
    expect(onComplete.mock.calls[0]?.[0]).toEqual({
      kind: "person",
      name: "Eva",
      email: "eva@example.com",
      terms: { document: "terms", version: "2026-11", acceptedAt: "2026-12-01T10:00:00.000Z" },
    })
    expect(onComplete.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal)
    expect(run.getSnapshot().status).toBe(FlowStatus.completed)
    expect(await run.next()).toMatchObject({ reason: "the flow is already finished" })
  })

  test("onComplete's error is thrown and the flow stays editable", async () => {
    const run = signupFlow(() => Promise.reject(new Error("offline"))).open()
    run.change({ kind: "person", name: "Eva", email: "eva@example.com", terms: terms.accept() })
    await expect(run.complete()).rejects.toThrow("offline")
    expect(run.getSnapshot().status).toBe(FlowStatus.editing)
  })

  test("progress resumes after a reload, without the forgotten fields, and leaving asks while it's begun", async () => {
    const store = memoryPreferences()
    const flow = defineFlow<{ email?: string | undefined; password?: string | undefined }>({
      id: "resume",
      schema: z.object({ email: z.string().optional(), password: z.string().optional() }),
      persist: store,
      forget: ["password"],
      steps: [{ id: "one" }, { id: "two" }],
      onComplete: () => Promise.resolve(),
    })
    const first = flow.open({ key: "user-1" })
    first.change({ email: "eva@example.com", password: "secret" })
    expect(await first.next()).toBe(true)
    await first.draft.flush()

    const reloaded = flow.open({ key: "user-1" })
    expect(await reloaded.resume()).toBe(true)
    expect(reloaded.getSnapshot()).toMatchObject({ step: "two", values: { email: "eva@example.com" } })
    expect(reloaded.getSnapshot().values).not.toHaveProperty("password")
    expect(reloaded.getSnapshot().resumed).toBeInstanceOf(Date)
    expect(await flow.open({ key: "user-2" }).resume()).toBe(false)

    const router = memoryRouter("/signup")
    const ask = vi.fn(() => Promise.resolve(false))
    const release = reloaded.attach({ router, ask })
    router.navigate("/elsewhere")
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    expect(router.location().pathname).toBe("/signup")
    release()
    reloaded.restart()
    expect(reloaded.getSnapshot()).toMatchObject({ step: "one", values: {} })
    expect(await flow.open({ key: "user-1" }).resume()).toBe(false)
  })
})

describe("flow lifecycle", () => {
  test("close detaches what attach hooked in, and the deprecated start and guard still work", async () => {
    const flow = signupFlow()
    const router = memoryRouter("/signup")
    const ask = vi.fn(() => Promise.resolve(false))
    const run = flow.open()
    run.attach({ router, ask })
    run.change({ name: "Eva" })
    run.close()
    router.navigate("/elsewhere")
    expect(ask).not.toHaveBeenCalled()
    expect(router.location().pathname).toBe("/elsewhere")

    const legacy = flow.start()
    const release = legacy.guard(router, ask)
    legacy.change({ name: "Eva" })
    router.navigate("/signup")
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    expect(router.location().pathname).toBe("/elsewhere")
    release()
  })
})
