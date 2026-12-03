import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-action-label-rule-")
const flagged = (source: string, options?: Record<string, unknown>) =>
  lint({ "eskais/action-label": options ? ["error", options] : "error" }, source).map(({ line, message }) => [
    line,
    /^"([^"]+)"/.exec(message)?.[1],
  ])

test("flags a written label longer than three words on Button, ConfirmButton and FormActions", () => {
  expect(
    flagged(`export const A = () => <Button>Save all of your changes</Button>
export const B = () => <ConfirmButton onConfirm={() => {}}>Delete this project forever</ConfirmButton>
export const C = () => <FormActions submitLabel="Create the new project" cancel={"Go back to the list"} />
export const D = () => <Button><PlusIcon /> Add a new task now</Button>
export const E = () => <ui.Button>{"Send the message now"}</ui.Button>`),
  ).toEqual([
    [1, "Save all of your changes"],
    [2, "Delete this project forever"],
    [3, "Create the new project"],
    [3, "Go back to the list"],
    [4, "Add a new task now"],
    [5, "Send the message now"],
  ])
})

test("leaves short labels, translations, variables and other elements alone", () => {
  expect(
    flagged(`export const A = () => <Button>Save</Button>
export const B = () => <Button variant="destructive">Delete project</Button>
export const C = () => <Button>{t("actions.saveEverything")}</Button>
export const D = ({ label }: { label: string }) => <Button>Save {label} and continue</Button>
export const E = () => <FormActions submitLabel={labels.submit} cancel="Cancel" />
export const F = () => <p>Save all of your changes before you leave</p>
export const G = () => <Button size="icon" aria-label="Close the side panel now"><XIcon /></Button>
export const H = () => <Button>Sign — in</Button>`),
  ).toEqual([])
})

test("takes a maximum, an allow-list and more components", () => {
  expect(flagged(`export const A = () => <Button>Save and close</Button>`, { maxWords: 2 })).toEqual([
    [1, "Save and close"],
  ])
  expect(flagged(`export const A = () => <Button>Back to sign in</Button>`, { allow: ["Back to sign in"] })).toEqual([])
  expect(
    flagged(`export const A = () => <SettingsDangerAction label="Delete the whole account now" trigger="Delete" />`, {
      components: { SettingsDangerAction: ["trigger", "label"] },
    }),
  ).toEqual([[1, "Delete the whole account now"]])
})
