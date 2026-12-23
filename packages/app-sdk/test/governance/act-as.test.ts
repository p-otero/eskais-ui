import { checkAction } from "../../src/entry/blocks.ts"
import { runGoverned } from "../../src/action/governed.ts"
import { describe, expect, test } from "vitest"

import de from "../../locales/de.json"
import es from "../../locales/es.json"
import fr from "../../locales/fr.json"
import pt from "../../locales/pt.json"
import { actAs, actorsOf, actsAsAgent } from "../../src/session/actor.ts"
import {
  TargetKind,
  AgentAccess,
  ActorKind,
  DecisionKind,
  defineApp,
  defineLocale,
  ResourceAction,
} from "../../src/index.ts"
import { withTenant } from "../../src/tenant/tenant.ts"
import { governance, Operation, person, seed } from "./governance-fixtures.ts"
import { allowed, denial, denied } from "../decisions.ts"

const assistant = { id: "assistant", name: "Assistant" }
const row = { kind: TargetKind.row, row: seed[0]! } as const

describe("session.actAs", () => {
  test("the agent's grant narrows what it may do for the person, never widening it", () => {
    const { refund } = governance()
    const ana = person("Ana Ruiz")
    const reader = ana.actAs!(assistant, { permissions: AgentAccess.readOnly })
    expect(reader.attenuation!(ResourceAction.list)).toBe(true)
    expect(reader.attenuation!(ResourceAction.get)).toBe(true)
    expect(reader.attenuation!(ResourceAction.update)).toEqual(denial("Assistant acts for you read-only"))
    expect(checkAction(refund, row, { session: ana })).toEqual(allowed)
    expect(checkAction(refund, row, { session: reader })).toEqual(denied("Assistant acts for you read-only"))

    const granted = ana.actAs!(assistant, { permissions: [ResourceAction.list, refund.id, ResourceAction.remove] })
    expect(checkAction(refund, row, { session: granted })).toEqual(allowed)
    expect(granted.attenuation!(ResourceAction.update)).toEqual(denial("Assistant wasn't granted update for you"))
    const without = person("Ana Ruiz", [Operation.refund]).actAs!(assistant, { permissions: [refund.id] })
    expect(checkAction(refund, row, { session: without, notAllowed: "No" })).toEqual(denied("No"))

    const both = ana.actAs!(assistant, { permissions: { readOnly: true, allow: [refund.id] } })
    expect([
      both.attenuation!(ResourceAction.get),
      both.attenuation!(refund.id),
      both.attenuation!(ResourceAction.create),
    ]).toEqual([true, true, denial("Assistant acts for you read-only")])
    expect(ana.actAs!(assistant).attenuation!(ResourceAction.update)).toBe(true)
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
    expect(second.has).toBe(ana.has)
    expect(second.attenuation!(ResourceAction.update)).toBe(true)
    expect(second.attenuation!(ResourceAction.list)).toEqual(denial("helper wasn't granted list for you"))
    expect(second.attenuation!(ResourceAction.remove)).toEqual(denial("Assistant wasn't granted remove for you"))
  })

  test("an action with no can of its own is still limited by the grant, and its refusal says so", async () => {
    const { archive, refund } = governance()
    const reader = person().actAs!(assistant, { permissions: AgentAccess.readOnly })
    expect(checkAction(archive, row, { session: reader })).toEqual(denied("Assistant acts for you read-only"))
    await expect(runGoverned(refund, row, { reason: "late" }, { session: reader })).rejects.toThrow(
      "orders.refund was refused: Assistant acts for you read-only. [refused:orders.refund]",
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
      expect(reader.attenuation!(ResourceAction.update)).toEqual(denial(readOnly))
      const listed = person().actAs!(agent, { permissions: [ResourceAction.list], locale })
      expect(listed.attenuation!(ResourceAction.remove)).toEqual(denial(notGranted))
    }
  })

  test("an app's actors and a tenant's view act too, the person's permissions answering first", () => {
    const { orders } = governance()
    const app = defineApp({ resources: [orders] })
    const target = seed[0]!
    const viewer = app.as({ id: "v", permissions: [Operation.read] }, { agent: assistant })
    expect(viewer.check([ResourceAction.list, orders])).toEqual(allowed)
    expect(viewer.check([ResourceAction.update, orders], { on: target })).toMatchObject({
      kind: DecisionKind.denied,
    })
    const editor = { id: "e", permissions: [Operation.read, Operation.write] }
    expect(app.as(editor).check([ResourceAction.update, orders], { on: target })).toEqual(allowed)
    const acting = app.as(editor, { tenant: "north", agent: { ...assistant, grant: AgentAccess.readOnly } })
    expect(acting.check([ResourceAction.list, orders])).toEqual(allowed)
    expect(acting.check([ResourceAction.update, orders], { on: target })).toMatchObject({
      kind: DecisionKind.denied,
      reason: "Assistant acts for you read-only",
    })

    const elsewhere = withTenant(app.as(editor, { tenant: "north" }), "south").actAs!(assistant)
    expect(elsewhere.tenant).toBe("south")
  })
})
