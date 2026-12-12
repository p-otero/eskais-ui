import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-destructive-confirm-rule-")
const flagged = (source: string, options?: Record<string, unknown>) => {
  const diagnostics = lint(
    {
      "eskais/destructive-needs-confirm": options ? ["error", options] : "error",
    },
    source,
  )
  return () => diagnostics().map(({ line, message }) => [line, /^(\w+) "([^"]*)"/.exec(message)?.slice(1).join(" ")])
}

const flagsDestructive = flagged(`export const A = () => <Button variant="destructive" onClick={stop}>Stop</Button>
export const B = () => <Button onClick={remove}>Delete project</Button>
export const C = () => <DropdownMenuItem onClick={remove}><TrashIcon /> Remove</DropdownMenuItem>
export const D = () => <Button size="icon" aria-label="Discard draft"><XIcon /></Button>
export const E = () => <ContextMenuItem>Eliminar archivo</ContextMenuItem>
export const F = () => <ui.MenuItem>{"Borrar"}</ui.MenuItem>
export const G = () => <Button variant="destructive">{t("revoke")}</Button>
export const H = () => <Button>Revoke access</Button>`)
test("flags a destructive variant or label without data-agent-confirm", () => {
  expect(flagsDestructive()).toEqual([
    [1, "Button Stop"],
    [2, "Button Delete project"],
    [3, "DropdownMenuItem Remove"],
    [4, "Button Discard draft"],
    [5, "ContextMenuItem Eliminar archivo"],
    [6, "MenuItem Borrar"],
    [7, "Button Button"],
    [8, "Button Revoke access"],
  ])
})

const leavesConfirmed =
  flagged(`export const A = () => <Button variant="destructive" data-agent-confirm="Deletes it">Delete</Button>
export const B = () => <ConfirmDialog tone="destructive" agentConfirm="Deletes it" trigger={<Button variant="destructive">Delete</Button>} />
export const C = () => <ConfirmButton agentConfirm="Deletes it">Delete</ConfirmButton>
export const D = () => <AlertDialogTrigger render={<Button variant="destructive">Delete</Button>} />
export const E = () => <AlertDialogClose data-agent-confirm="Deletes it" render={<Button variant="destructive">Delete</Button>} />
export const F = () => <Button {...props} variant="destructive">Delete</Button>
export const G = () => <Button variant="destructive" data-agent-hidden="">Stop</Button>
export const H = () => <Button>Save</Button>
export const I = () => <Button>Removed items</Button>
export const J = () => <p>Delete</p>
export const K = () => <Button>{label}</Button>`)
test("leaves a confirmed control, a confirmation's trigger, a spread, a hidden one and other labels", () => {
  expect(leavesConfirmed()).toEqual([])
})

const flagsUnconfirmedClose = flagged(
  `export const A = () => <AlertDialogClose render={<Button variant="destructive">Delete</Button>} />`,
)
test("flags the action of a hand-built alert dialog without data-agent-confirm", () => {
  expect(flagsUnconfirmedClose()).toEqual([[1, "Button Delete"]])
})

const takesOptions = [
  flagged(`export const A = () => <Button>Archive project</Button>`, {
    words: ["archive"],
  }),
  flagged(`export const A = () => <DangerAction>Delete</DangerAction>`, {
    components: ["DangerAction"],
  }),
  flagged(`export const A = () => <SafeDelete trigger={<Button>Delete</Button>} />`, { confirming: ["SafeDelete"] }),
] as const
test("takes more words, components and confirming wrappers", () => {
  expect(takesOptions[0]()).toEqual([[1, "Button Archive project"]])
  expect(takesOptions[1]()).toEqual([[1, "DangerAction Delete"]])
  expect(takesOptions[2]()).toEqual([])
})
