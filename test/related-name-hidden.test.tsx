import { createSession, defineLocale, format as formatIn, type Session } from "@eskais/app-sdk"
import { relatedTitleOf } from "@eskais/app-sdk/blocks"
import { relationContext } from "@eskais/app-sdk/blocks/react"
import { defineExport, defineImport, ExportFormat, ExportOutcomeKind } from "@eskais/app-sdk/files"
import { historyWords } from "@eskais/app-sdk/history"
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { ResourceDetail } from "@/components/ui/resource-detail"
import { filterSchemaOf } from "@/components/ui/resource-filter-schema"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { dataLabelsOf } from "@eskais/app-sdk"
import { FilterFieldKind } from "@/lib/filter-schema"

import {
  Brings,
  clerk,
  manager,
  namedShop,
  permissionClient,
  PermissionLayer,
  readsAnswered,
  type Person,
} from "./fixtures/related-permission"

afterEach(cleanup)

const sessionOf = (person: Person): Session => createSession({ user: person })
const english = defineLocale("en", { base: en })
const leaks = /secret|CUS-1|7,?041/u
// Spec: a block shows no row until `me` and the service have answered, so each test starts from there.
async function show(person: Person, block: ReactNode) {
  cleanup()
  const client = permissionClient()
  render(
    <PermissionLayer person={person} queryClient={client}>
      {block}
    </PermissionLayer>,
  )
  await readsAnswered(client)
}

const titlesFor = async (brings: Brings, person: Person) => {
  const session = sessionOf(person)
  const context = {
    ...relationContext(new QueryClient(), session),
    signal: new AbortController().signal,
    session,
  }
  const importer = defineImport(namedShop(brings))
  const checked = await importer.check([{ number: "INV-2", clientId: 7041 }], 2, { context })
  return checked.rows.map(({ titles }) => titles?.clientId)
}

describe.each(Object.values(Brings))(
  "a relation's `show` follows the field's `can` (the row brings the %s)",
  (brings) => {
    const relationKey = brings === Brings.record ? "client" : "clientId"
    const blocks = {
      "the table": () => <ResourceTable resource={namedShop(brings)} />,
      "the record's page": () => <ResourceDetail resource={namedShop(brings)} id={1} />,
    }

    test.each(Object.entries(blocks))(
      "%s keeps the relation and its link, and says its name is hidden",
      async (_name, block) => {
        await show(manager, block())
        await screen.findByRole("link", { name: "secret client" })
        await show(clerk, block())
        const link = await screen.findByRole("link", { name: "Hidden" })
        expect(link.getAttribute("href")).toContain("7041")
        expect(document.body.textContent).not.toMatch(leaks)
      },
    )

    test("the link goes when the person may not open the record", async () => {
      await show(clerk, <ResourceTable resource={namedShop(brings, { canOpen: false })} />)
      await screen.findAllByText("Hidden")
      expect(screen.queryByRole("link", { name: "Hidden" })).toBeNull()
      expect(document.body.textContent).not.toMatch(leaks)
    })

    test("the table doesn't sort by a name that's hidden", async () => {
      await show(manager, <ResourceTable resource={namedShop(brings)} />)
      await screen.findByText("secret client")
      expect(within(screen.getByRole("columnheader", { name: /^Client$/u })).queryByRole("button")).not.toBeNull()
      await show(clerk, <ResourceTable resource={namedShop(brings)} />)
      await screen.findAllByText("Hidden")
      expect(within(screen.getByRole("columnheader", { name: /^Client$/u })).queryByRole("button")).toBeNull()
      expect(within(screen.getByRole("columnheader", { name: /^Number$/u })).queryByRole("button")).not.toBeNull()
    })

    test("the form's picker, chosen and among its options", async () => {
      await show(clerk, <ResourceForm resource={namedShop(brings)} id={1} />)
      const picker = await screen.findByRole("combobox", { name: /Client/u })
      fireEvent.focus(picker)
      fireEvent.click(picker)
      expect((await screen.findByRole("option")).textContent).toBe("Hidden")
      expect(picker).toHaveProperty("value", "Hidden")
      // Spec: what the form sends is the id, in a field nobody sees.
      for (const sent of document.querySelectorAll("[data-slot=combobox-form-input]")) sent.remove()
      expect(document.body.textContent).not.toMatch(leaks)
    })

    test("a filter's options", () => {
      const invoices = namedShop(brings)
      const optionOf = (person: Person) => {
        const schema = filterSchemaOf(invoices, dataLabelsOf(english), sessionOf(person))
        const field = Object.values(schema).find(({ kind }) => kind === FilterFieldKind.remoteOption)
        return field?.kind === FilterFieldKind.remoteOption
          ? field.getLabel({ id: 7041, code: "CUS-1", name: "secret client" })
          : ""
      }
      expect(optionOf(clerk)).toBe("Hidden")
      expect(optionOf(manager)).toBe("secret client")
    })

    test.each([ExportFormat.csv, ExportFormat.json])("a %s export", async (format) => {
      const fileOf = async (person: Person) => {
        const session = sessionOf(person)
        const outcome = await defineExport(namedShop(brings), {
          formats: [format],
          columns: ["number", "client", "client.region"],
        }).run({ filter: {}, sort: [] }, { session, context: relationContext(new QueryClient(), session) })
        return outcome.kind === ExportOutcomeKind.file ? outcome.file.text() : ""
      }
      const seen = await fileOf(manager)
      expect(seen).toContain("secret client")
      expect(seen).toContain("secret region")
      const unseen = await fileOf(clerk)
      expect(unseen.match(/Hidden/gu)).toHaveLength(2)
      expect(unseen).not.toMatch(leaks)
    })

    test("a record's history", () => {
      const change = {
        path: relationKey === "client" ? "clientId" : relationKey,
        before: null,
        after: 7041,
        hidden: false,
      }
      const wordsFor = (session?: Session) =>
        historyWords(namedShop(brings), {
          format: formatIn("en"),
          relationTitle: () => "secret client",
          ...(session ? { session } : {}),
        }).change(change)
      expect(wordsFor(sessionOf(clerk))).toBe("Client: Not set → Hidden")
      expect(wordsFor()).toBe("Client: Not set → Hidden")
      expect(wordsFor(sessionOf(manager))).toBe("Client: Not set → secret client")
    })

    test("an import's preview", async () => {
      expect(await titlesFor(brings, clerk)).toEqual(["Hidden"])
      expect(await titlesFor(brings, manager)).toEqual(["secret client"])
    })
  },
)

test("the word is in the reader's language, and a relation with nothing hidden shows its record", () => {
  const relation = namedShop(Brings.record)
    .recordColumns()
    .find(({ key }) => key === "client")?.relation
  const record = { id: 7041, code: "CUS-1", name: "secret client" }
  const locale = defineLocale("es", { base: es })
  expect(relatedTitleOf(relation!, record, { session: sessionOf(clerk), locale })).toBe("Oculto")
  expect(relatedTitleOf({ target: relation!.target }, record, { session: sessionOf(clerk), locale })).toBe("CUS-1")
})
