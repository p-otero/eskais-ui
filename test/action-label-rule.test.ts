import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-action-label-rule-")
const flagged = (source: string, options?: Record<string, unknown>) => {
  const diagnostics = lint({ "eskais/action-label": options ? ["error", options] : "error" }, source)
  return () => diagnostics().map(({ line, message }) => [line, /^"([^"]+)"/.exec(message)?.[1]])
}

const flagsWrittenLabel = flagged(`export const A = () => <Button>Save all of your changes</Button>
export const B = () => <ConfirmButton onConfirm={() => {}}>Delete this project forever</ConfirmButton>
export const C = () => <FormActions submitLabel="Create the new project" cancel={"Go back to the list"} />
export const D = () => <Button><PlusIcon /> Add a new task now</Button>
export const E = () => <ui.Button>{"Send the message now"}</ui.Button>`)
test("flags a written label longer than three words on Button, ConfirmButton and FormActions", () => {
  expect(flagsWrittenLabel()).toEqual([
    [1, "Save all of your changes"],
    [2, "Delete this project forever"],
    [3, "Create the new project"],
    [3, "Go back to the list"],
    [4, "Add a new task now"],
    [5, "Send the message now"],
  ])
})

const leavesShortLabels = flagged(`export const A = () => <Button>Save</Button>
export const B = () => <Button variant="destructive">Delete project</Button>
export const C = () => <Button>{t("actions.saveEverything")}</Button>
export const D = ({ label }: { label: string }) => <Button>Save {label} and continue</Button>
export const E = () => <FormActions submitLabel={labels.submit} cancel="Cancel" />
export const F = () => <p>Save all of your changes before you leave</p>
export const G = () => <Button size="icon" aria-label="Close the side panel now"><XIcon /></Button>
export const H = () => <Button>Sign — in</Button>`)
test("leaves short labels, translations, variables and other elements alone", () => {
  expect(leavesShortLabels()).toEqual([])
})

const takesMaximumAllow = [
  flagged(`export const A = () => <Button>Save and close</Button>`, { maxWords: 2 }),
  flagged(`export const A = () => <Button>Back to sign in</Button>`, { allow: ["Back to sign in"] }),
  flagged(`export const A = () => <SettingsDangerAction label="Delete the whole account now" trigger="Delete" />`, {
    components: { SettingsDangerAction: ["trigger", "label"] },
  }),
] as const
test("takes a maximum, an allow-list and more components", () => {
  expect(takesMaximumAllow[0]()).toEqual([[1, "Save and close"]])
  expect(takesMaximumAllow[1]()).toEqual([])
  expect(takesMaximumAllow[2]()).toEqual([[1, "Delete the whole account now"]])
})
