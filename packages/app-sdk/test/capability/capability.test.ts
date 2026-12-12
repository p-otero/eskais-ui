import { describe, expect, test } from "vitest"

import en from "../../locales/en.json"
import {
  ActionTargetKind,
  createSession,
  defineAction,
  defineCapability,
  defineConsent,
  defineLocale,
  definePermissions,
  msg,
  plainText,
  richParts,
} from "../../src/index.ts"

type Doctor = { id: number; verified: boolean }

const locale = defineLocale("en", {
  base: en,
  messages: { prescriptions: { unverified: "The doctor's registration isn't verified yet." } },
})

const sendPrescription = defineCapability<Doctor>({
  id: "prescriptions.send",
  can: (doctor) => doctor.verified,
  reason: msg("prescriptions.unverified"),
  requires: "write",
})

const row = (verified: boolean) => ({ kind: ActionTargetKind.row, row: { id: 1, verified } }) as const

const Op = { read: "read", write: "write" } as const
const permissions = definePermissions({
  operations: Op,
  uses: {},
  roles: (claims: { role: string }) => claims.role,
  rules: { roles: { doctor: { read: true, write: true }, viewer: { read: true } } },
})

describe("defineCapability", () => {
  test("asks the permission first, then the capability, with the reason in the locale", () => {
    const doctor = permissions.session({ user: null, claims: { role: "doctor" } })
    const viewer = permissions.session({ user: null, claims: { role: "viewer" } })
    const unverified = { id: 1, verified: false }
    expect(sendPrescription.state(unverified, { session: viewer, notAllowed: "No permission" })).toMatchObject({
      enabled: false,
      reason: "No permission",
    })
    expect(sendPrescription.state(unverified, { session: doctor, locale })).toEqual({
      allowed: { allowed: false, reason: "The doctor's registration isn't verified yet." },
      enabled: false,
      reason: "The doctor's registration isn't verified yet.",
    })
    expect(sendPrescription.check({ id: 1, verified: true }, { session: doctor })).toBe(true)
  })

  test("turns an action off per row with the reason, after the session's own refusal", () => {
    const send = defineAction<Doctor>({
      id: "prescriptions.send",
      capabilities: [sendPrescription],
      run: () => Promise.resolve(),
    }).in(locale)
    const session = createSession({ user: null })
    expect(send.check(row(false), session)).toEqual({
      allowed: false,
      reason: "The doctor's registration isn't verified yet.",
    })
    expect(send.check(row(true), session)).toBe(true)
    const closed = createSession({ user: null, can: () => ({ allowed: false, reason: "Closed." }) })
    expect(send.check(row(false), closed)).toEqual({ allowed: false, reason: "Closed." })
  })

  test("an action without a resource asks its capabilities about nothing", () => {
    let open = false
    const store = defineCapability({ id: "store.open", can: () => open, reason: "The store is closed." })
    const sync = defineAction({ id: "store.sync", capabilities: [store], run: () => Promise.resolve() })
    expect(sync.check({ kind: ActionTargetKind.none })).toEqual({ allowed: false, reason: "The store is closed." })
    open = true
    expect(sync.check({ kind: ActionTargetKind.none })).toBe(true)
  })

  test("the names before `can` and `requires` still gate it", () => {
    const signable = defineCapability<Doctor>({
      id: "doctor.sign",
      requires: (doctor) => doctor.verified,
      reason: "Not verified.",
      permission: "write",
    })
    const reader = createSession({ user: null, can: () => ({ allowed: false, reason: "Closed." }) })
    expect(signable.check({ id: 1, verified: true })).toBe(true)
    expect(signable.check({ id: 1, verified: false })).toEqual({ allowed: false, reason: "Not verified." })
    expect(signable.check({ id: 1, verified: true }, { session: reader })).toEqual({
      allowed: false,
      reason: "Closed.",
    })
  })
})

describe("defineConsent", () => {
  const terms = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

  test("records the document, its version and when, and refuses another version", async () => {
    const record = terms.accept(new Date("2026-12-04T09:00:00Z"))
    expect(record).toEqual({ document: "terms", version: "2026-11", acceptedAt: "2026-12-04T09:00:00.000Z" })
    expect(terms.isAccepted(record)).toBe(true)
    expect(terms.isAccepted({ ...record, version: "2025-01" })).toBe(false)
    expect(terms.check(null, { locale })).toEqual({ allowed: false, reason: "Accept the terms to continue." })
    expect(await terms.schema["~standard"].validate(null)).toEqual({
      issues: [{ message: 'consent.required|{"document":"terms"}' }],
    })
    expect(await terms.schema["~standard"].validate(record)).toEqual({ value: record })
  })

  test("an optional consent submits nothing when unchecked, and its title comes from the catalog", async () => {
    const news = defineConsent({ document: "news", version: "1", href: "/news", required: false })
    expect(news.check(undefined)).toBe(true)
    expect(await news.schema["~standard"].validate(undefined)).toEqual({ value: null })
    const named = defineLocale("en", { base: en, messages: { consents: { news: "newsletter terms" } } })
    expect(news.title(named)).toBe("newsletter terms")
  })
})

describe("richParts", () => {
  test("splits a message at its tags, and leaves anything else as text", () => {
    const parts = richParts("I accept the <link>terms <b>now</b></link> & <i>x</i>", ["link", "b"])
    expect(parts).toEqual([
      "I accept the ",
      { tag: "link", children: ["terms ", { tag: "b", children: ["now"] }] },
      " & <i>x</i>",
    ])
    expect(richParts("<link>open", ["link"])).toEqual(["<link>", "open"])
    expect(richParts("a </link> b", ["link"])).toEqual(["a ", "</link>", " b"])
    expect(plainText(parts)).toBe("I accept the terms now & <i>x</i>")
  })
})
