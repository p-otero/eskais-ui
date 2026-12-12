import { describe, expect, test } from "vitest"

import de from "../../locales/de.json"
import es from "../../locales/es.json"
import fr from "../../locales/fr.json"
import pt from "../../locales/pt.json"
import {
  actAs,
  ActionTargetKind,
  actorsOf,
  actsAsAgent,
  AgentAccess,
  ActorKind,
  defineLocale,
  definePermissions,
  ResourceAction,
  withTenant,
} from "../../src/index.ts"
import { governance, person, seed } from "./governance-fixtures.ts"

const assistant = { id: "assistant", name: "Assistant" }

describe("session.actAs", () => {
  test("the agent gets the person's permissions intersected with its grant, never more", () => {
    const ana = person("Ana Ruiz", [ResourceAction.remove])
    const reader = ana.actAs!(assistant, { permissions: AgentAccess.readOnly })
    expect(reader.can(ResourceAction.list)).toBe(true)
    expect(reader.can(ResourceAction.get, { resource: "orders" })).toBe(true)
    expect(reader.can(ResourceAction.update, { resource: "orders" })).toEqual({
      allowed: false,
      reason: "Assistant acts for you read-only",
    })
    expect(reader.can(ResourceAction.remove)).toEqual({ allowed: false, reason: "Ana Ruiz can't remove" })

    const allowed = ana.actAs!(assistant, {
      permissions: [ResourceAction.list, "orders.refund", ResourceAction.remove],
    })
    expect(allowed.can("orders.refund")).toBe(true)
    expect(allowed.can(ResourceAction.remove)).toEqual({ allowed: false, reason: "Ana Ruiz can't remove" })
    expect(allowed.can(ResourceAction.update)).toEqual({
      allowed: false,
      reason: "Assistant wasn't granted update for you",
    })

    const both = ana.actAs!(assistant, { permissions: { readOnly: true, allow: ["orders.refund"] } })
    expect([both.can(ResourceAction.get), both.can("orders.refund"), both.can(ResourceAction.create)]).toEqual([
      true,
      true,
      { allowed: false, reason: "Assistant acts for you read-only" },
    ])
    expect(ana.actAs!(assistant).can(ResourceAction.update)).toBe(true)
  })

  test("actors hold the chain, agent first; acting again narrows and adds to it", () => {
    const ana = person()
    expect(actorsOf(ana)).toEqual([{ kind: ActorKind.person, id: "ana-ruiz", name: "Ana Ruiz" }])
    const first = actAs(ana, assistant, { permissions: [ResourceAction.list, ResourceAction.update] })
    const second = first.actAs!({ id: "helper" }, { permissions: [ResourceAction.update, ResourceAction.remove] })
    expect(actorsOf(second).map((actor) => `${actor.kind}:${actor.id}`)).toEqual([
      "agent:helper",
      "agent:assistant",
      "person:ana-ruiz",
    ])
    expect(actsAsAgent(second)).toBe(true)
    expect(actsAsAgent(ana)).toBe(false)
    expect(second.can(ResourceAction.update)).toBe(true)
    expect(second.can(ResourceAction.list)).toEqual({ allowed: false, reason: "helper wasn't granted list for you" })
    expect(second.can(ResourceAction.remove)).toEqual({
      allowed: false,
      reason: "Assistant wasn't granted remove for you",
    })
  })

  test("an action that asks the session nothing is still limited by the grant, and its refusal says so", async () => {
    const { archive, refund } = governance()
    const row = { kind: ActionTargetKind.row, row: seed[0]! } as const
    const reader = person().actAs!(assistant, { permissions: AgentAccess.readOnly })
    expect(archive.check(row, { session: reader })).toEqual({
      allowed: false,
      reason: "Assistant acts for you read-only",
    })
    await expect(refund.execute(row, { reason: "late" }, { session: reader })).rejects.toThrow(
      "orders.refund isn't available: Assistant acts for you read-only. [unavailable:orders.refund]",
    )
  })

  test("refusals are worded in the session's language: Spanish, French, German and Portuguese", () => {
    const cases = [
      [es, "es", "Asistente actúa por ti solo en lectura", "Asistente no tiene permiso para remove en tu nombre"],
      [fr, "fr", "Asistente agit pour vous en lecture seule", "Asistente n'a pas reçu le droit remove en votre nom"],
      [
        de,
        "de",
        "Asistente handelt für dich nur lesend",
        "Asistente hat keine Berechtigung für remove in deinem Namen",
      ],
      [pt, "pt", "Asistente age por você apenas em leitura", "Asistente não recebeu permissão para remove em seu nome"],
    ] as const
    for (const [messages, code, readOnly, notGranted] of cases) {
      const locale = defineLocale(code, { messages })
      const agent = { id: "a", name: "Asistente" }
      const reader = person().actAs!(agent, { permissions: AgentAccess.readOnly, locale })
      expect(reader.can(ResourceAction.update)).toEqual({ allowed: false, reason: readOnly })
      const listed = person().actAs!(agent, { permissions: [ResourceAction.list], locale })
      expect(listed.can(ResourceAction.remove)).toEqual({ allowed: false, reason: notGranted })
    }
  })

  test("definePermissions' sessions and a tenant's view act too, keeping `rules.otherwise`'s reason first", () => {
    const permissions = definePermissions({
      operations: { read: "read", write: "write" },
      uses: { [ResourceAction.list]: "read", [ResourceAction.update]: "write" },
      roles: (claims: { role: string }) => claims.role,
      rules: {
        roles: { editor: { read: true, write: true } },
        otherwise: { viewer: () => ({ allowed: false, reason: "viewers only read" }) },
      },
    })
    const viewer = permissions.session({ user: { id: "v" }, claims: { role: "viewer" } })
    expect(viewer.actAs!(assistant).can(ResourceAction.update)).toEqual({ allowed: false, reason: "viewers only read" })
    const editor = permissions.session({ user: { id: "e" }, claims: { role: "editor" }, tenant: "north" })
    const acting = editor.actAs!(assistant, { permissions: AgentAccess.readOnly })
    expect(acting.can(ResourceAction.list)).toBe(true)
    expect(acting.can(ResourceAction.update)).toEqual({ allowed: false, reason: "Assistant acts for you read-only" })

    const elsewhere = withTenant(editor, "south").actAs!(assistant)
    expect(elsewhere.tenant).toBe("south")
  })
})
