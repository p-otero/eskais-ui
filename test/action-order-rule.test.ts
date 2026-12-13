import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-action-order-rule-")
const flagged = (source: string, options?: Record<string, unknown>) => {
  const diagnostics = lint({ "eskais/action-order": options ? ["error", options] : "error" }, source)
  return () => diagnostics().map(({ line }) => line)
}

const flagsPrimaryAction = flagged(`export const A = () => (
  <DialogFooter>
    <Button>Save</Button>
    <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
  </DialogFooter>
)
export const B = () => (
  <div className="flex justify-end gap-items">
    <Button type="submit" variant="outline">Save</Button>
    <Button variant="ghost">Cancel</Button>
  </div>
)
export const C = () => (
  <div className={cn("flex flex-col sm:flex-row sm:justify-end")}>
    <ConfirmButton variant="destructive">Delete</ConfirmButton>
    <Button variant="outline">Keep</Button>
  </div>
)`)
test("flags a primary action before the others in a footer or an end-aligned action row", () => {
  expect(flagsPrimaryAction()).toEqual([3, 9, 15])
})

const acceptsPrimaryAt = flagged(`export const A = () => (
  <DialogFooter>
    <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
    <Button>Save</Button>
  </DialogFooter>
)
export const B = () => (
  <div className="flex gap-items">
    <Button>Default</Button>
    <Button variant="outline">Outline</Button>
  </div>
)
export const C = () => (
  <div className="flex justify-end gap-items">
    <Button>Save</Button>
    <Button>Publish</Button>
  </div>
)
export const D = () => (
  <div className="flex flex-col justify-end">
    <Button>Save</Button>
    <Button variant="outline">Cancel</Button>
  </div>
)`)
test("accepts the primary at the end, ambiguous rows and rows that aren't action rows", () => {
  expect(acceptsPrimaryAt()).toEqual([])
})

const preferenceSource = `export const A = () => (
  <DialogFooter>
    <Button variant="outline">Cancel</Button>
    <SaveButton />
  </DialogFooter>
)
export const B = () => (
  <ActionRow>
    <Button>Save</Button>
    <Button variant="outline">Cancel</Button>
  </ActionRow>
)`

const followsProjectPreference = [
  flagged(preferenceSource),
  flagged(preferenceSource, { primary: "start", primaryComponents: ["SaveButton"] }),
  flagged(preferenceSource, { footers: ["ActionRow"] }),
] as const
test("follows a project's preference: the primary first, or a named component", () => {
  expect(followsProjectPreference[0]()).toEqual([])
  expect(followsProjectPreference[1]()).toEqual([4])
  expect(followsProjectPreference[2]()).toEqual([9])
})

test("FormActions and DialogFooter put the primary at the end, as the rule's default expects", () => {
  const formActions = readFileSync("registry/ui/form-actions.tsx", "utf8")
  expect(formActions.indexOf('type="submit"')).toBeGreaterThan(formActions.indexOf("{cancel === undefined"))
  expect(formActions).toContain("justify-end")
  expect(readFileSync("registry/ui/dialog.tsx", "utf8")).toContain("sm:flex-row sm:justify-end")
})
