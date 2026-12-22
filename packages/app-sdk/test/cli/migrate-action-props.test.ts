import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { afterAll, describe, expect, test } from "vitest"

import { main } from "../../src/cli/cli.ts"
import { migrateActionProps } from "../../src/cli/migrate-action-props.ts"
import { passesFor } from "../../src/cli/migrate.ts"

const projects: string[] = []
afterAll(() => {
  for (const project of projects) rmSync(project, { recursive: true, force: true })
})

const button = [
  'import { ActionTargetKind, refusalReason } from "@eskais/app-sdk"',
  'import { useAction } from "@eskais/app-sdk/react"',
  "export function Pay({ order }) {",
  "  const markPaid = useAction(markOrderPaid, { kind: ActionTargetKind.row, row: order })",
  "  return (",
  "    <Button disabled={markPaid.allowed !== true} tooltip={refusalReason(markPaid.allowed)} onClick={() => void markPaid.run()}>",
  "      Pay",
  "    </Button>",
  "  )",
  "}",
].join("\n")

const declaring = (options: string) =>
  [
    'import { defineAction, Reach } from "@eskais/app-sdk"',
    `export const markOrderPaid = defineAction({ id: "orders.markPaid", ${options}run: () => Promise.resolve() })`,
    "",
  ].join("\n")
const confirming = declaring("confirm: true, ")
const fully = passesFor(true).reduce((text, pass) => pass(text).source, button)

const migrateLines = (files: Readonly<Record<string, string>>) => {
  const project = mkdtempSync(join(tmpdir(), "app-sdk-migrate-props-"))
  projects.push(project)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(resolve(project, path, ".."), { recursive: true })
    writeFileSync(join(project, path), text)
  }
  const lines: string[] = []
  void main(["migrate", "--check"], project, (line) => {
    lines.push(line)
  })
  return lines
}
const navDialogNotes = (files: Readonly<Record<string, string>>) =>
  migrateLines(files).filter((line) => line.includes("NavDialogs"))

describe("app-sdk migrate on a button wired to useAction by hand", () => {
  test("spreads props for its disabled, reason and press, and drops refusalReason", () => {
    const { source, notes } = migrateActionProps(button)
    expect(source).toContain("    <Button {...markPaid.props}>\n")
    expect(source).not.toContain("refusalReason")
    expect(notes).toEqual([])
  })

  test("keeps a press of its own and says it skips the confirmation", () => {
    const own = button.replace("onClick={() => void markPaid.run()}", "onClick={() => void markPaid.run({ note })}")
    const { source, notes } = migrateActionProps(own)
    expect(source).toContain("<Button {...markPaid.props} onClick={() => void markPaid.run({ note })}>")
    expect(notes.map((note) => note.line)).toEqual([6])
    expect(notes[0]?.message).toContain("useAction(action, { on, input })")
  })

  test("with every pass, the button reads only props", () => {
    let text = button
    for (const pass of passesFor(true)) text = pass(text).source
    expect(text).toContain("<Button {...markPaid.props}>")
    expect(text).not.toMatch(/decision\.kind|tooltip=/u)
  })

  test("lists the props it spread where nothing renders NavDialogs, and not where something does", () => {
    expect(navDialogNotes({ "src/pay.tsx": button, "src/actions.ts": confirming })).toEqual([
      "src/pay.tsx:5 markPaid.props asks before an action that confirms in <NavDialogs />, which nothing here renders: render it under the <DataLayer>, or a press of one that confirms fails with why.",
    ])
    expect(
      navDialogNotes({
        "src/pay.tsx": button,
        "src/actions.ts": confirming,
        "src/shell.tsx": "export const Shell = () => <NavDialogs />\n",
      }),
    ).toEqual([])
  })

  test("lists the spread again on a later run while nothing renders NavDialogs, since the project still needs them", () => {
    const migrated = migrateActionProps(button).source
    expect(navDialogNotes({ "src/pay.tsx": migrated, "src/actions.ts": confirming })).toEqual([
      "src/pay.tsx:5 markPaid.props asks before an action that confirms in <NavDialogs />, which nothing here renders: render it under the <DataLayer>, or a press of one that confirms fails with why.",
    ])
    expect(
      navDialogNotes({
        "src/pay.tsx": migrated,
        "src/actions.ts": confirming,
        "src/shell.tsx": "export const Shell = () => <NavDialogs />\n",
      }),
    ).toEqual([])
  })

  test("lists a spread only when its action confirms or reaches past the app, so a later run comes back clean", () => {
    expect(migrateLines({ "src/pay.tsx": fully, "src/actions.ts": declaring("") })).toEqual([
      "--check reads the names only: the rewrites tsc points at run when you migrate.",
      "0 files to rewrite, 0 places to finish by hand.",
    ])
    expect(navDialogNotes({ "src/pay.tsx": fully, "src/actions.ts": declaring("confirm: false, ") })).toEqual([])
    expect(
      navDialogNotes({ "src/pay.tsx": fully, "src/actions.ts": declaring("effects: { reach: Reach.external }, ") }),
    ).toHaveLength(1)
  })

  test("warns once for the project, not as a place, about a spread whose action it can't read", () => {
    expect(migrateLines({ "src/pay.tsx": fully, "src/other.tsx": fully.replace("Pay(", "Other(") })).toEqual([
      "--check reads the names only: the rewrites tsc points at run when you migrate.",
      "2 useAction props spreads name actions this can't read here: if one confirms, render <NavDialogs /> under the <DataLayer>, or its press fails with why.",
      "0 files to rewrite, 0 places to finish by hand.",
    ])
  })

  test("reads code only: a NavDialogs or a confirm in a comment or a string, or a confirm inside a value, counts for nothing", () => {
    const commented = "// <NavDialogs /> goes in the shell\nexport const Shell = () => null\n"
    expect(
      navDialogNotes({ "src/pay.tsx": fully, "src/actions.ts": confirming, "src/shell.tsx": commented }),
    ).toHaveLength(1)
    for (const options of [
      "input: z.object({ confirm: z.boolean() }), ",
      'label: "confirm: yes", ',
      "/* confirm: true */ ",
      "effects: { confirm: true }, ",
    ]) {
      expect(navDialogNotes({ "src/pay.tsx": fully, "src/actions.ts": declaring(options) })).toEqual([])
    }
  })

  test("lists every spread on a line, and warns about props taken apart from useAction", () => {
    const two = [
      'import { useAction } from "@eskais/app-sdk/react"',
      "export function Pay() {",
      "  const paid = useAction(markOrderPaid)",
      "  const sent = useAction(markOrderPaid)",
      "  return <><Button {...paid.props}>Paid</Button><Button {...sent.props}>Sent</Button></>",
      "}",
      "",
    ].join("\n")
    expect(
      navDialogNotes({ "src/pay.tsx": two, "src/actions.ts": confirming }).map((line) => line.split(" ")[0]),
    ).toEqual(["src/pay.tsx:5", "src/pay.tsx:5"])
    const apart = [
      'import { useAction } from "@eskais/app-sdk/react"',
      "export function Pay() {",
      "  const { props } = useAction(markOrderPaid)",
      "  return <Button {...props}>Pay</Button>",
      "}",
      "",
    ].join("\n")
    expect(migrateLines({ "src/pay.tsx": apart, "src/actions.ts": confirming })).toContain(
      "1 useAction's props spread names an action this can't read here: if one confirms, render <NavDialogs /> under the <DataLayer>, or its press fails with why.",
    )
    expect(migrateLines({ "src/pay.tsx": apart, "src/actions.ts": declaring("") }).join("\n")).not.toContain(
      "NavDialogs",
    )
  })

  test("leaves a props spread alone when it isn't a useAction's", () => {
    const field = [
      'import { useField } from "./form"',
      "export function Name() {",
      '  const name = useField("name")',
      "  return <input {...name.props} />",
      "}",
    ].join("\n")
    expect(navDialogNotes({ "src/name.tsx": field })).toEqual([])
  })
})
