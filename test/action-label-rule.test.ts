import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-action-label-rule-")
const flagged = (source: string, options?: Record<string, unknown>) => {
  const diagnostics = lint({ "eskais/action-label": options ? ["error", options] : "error" }, source)
  return () => diagnostics().map(({ line, message }) => [line, /^"([^"]+)"/.exec(message)?.[1]])
}

const flagsWrittenLabel = flagged(`export const A = () => <Button>Save all of your changes</Button>
export const B = () => <ConfirmButton onConfirm={() => {}}>Delete this project forever</ConfirmButton>
export const C = () => <FormActions labels={{ submit: "Create the new project" }} cancel={"Go back to the list"} />
export const D = () => <Button><PlusIcon /> Add a new task now</Button>
export const E = () => <ui.Button>{"Send the message now"}</ui.Button>
export const F = () => <ConfirmDialog labels={{ confirm: "Delete this project forever", cancel: "Keep it" }} />
export const G = () => <FormDialog labels={{ submit: "Save", "cancel": "Go back to the list" }} />`)
test("flags a written label longer than three words on the buttons and on the dialogs that name theirs in labels", () => {
  expect(flagsWrittenLabel()).toEqual([
    [1, "Save all of your changes"],
    [2, "Delete this project forever"],
    [3, "Create the new project"],
    [3, "Go back to the list"],
    [4, "Add a new task now"],
    [5, "Send the message now"],
    [6, "Delete this project forever"],
    [7, "Go back to the list"],
  ])
})

const leavesShortLabels = flagged(`export const A = () => <Button>Save</Button>
export const B = () => <Button variant="destructive">Delete project</Button>
export const C = () => <Button>{t("actions.saveEverything")}</Button>
export const D = ({ label }: { label: string }) => <Button>Save {label} and continue</Button>
export const E = () => <FormActions labels={{ ...labels, submit: labels.submit }} cancel="Cancel" />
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

const catalogs = {
  "messages/en.json": JSON.stringify({
    save: "Save",
    orders: {
      remind: "Send the customer a payment reminder",
      archive: "Archive {count, plural, one {order} other {# orders}}",
    },
    resources: { orders: { actions: { markPaid: "Mark as paid now and notify" } } },
  }),
  "messages/es.json": JSON.stringify({
    save: "Guardar los cambios de este pedido",
    orders: { remind: "Recordar el pago", archive: "Archivar" },
    resources: { orders: { actions: { markPaid: "Marcar como pagado" } } },
  }),
}
const resolvesKeys = (() => {
  const diagnostics = lint(
    { "eskais/action-label": "error" },
    `export const A = () => <Button>{t("save")}</Button>
export const B = () => <Button><BellIcon /> {t("orders.remind")}</Button>
export const C = () => <FormActions labels={{ submit: msg("resources.orders.actions.markPaid") }} cancel={t("save")} />
export const D = () => <Button>{i18n.t(msg("orders.archive"))}</Button>
export const E = () => <Button>{t("not.in.any.catalog")}</Button>
export const F = () => <Button>{t(\`orders.\${kind}\`)}</Button>`,
    "src/orders.tsx",
    catalogs,
  )
  return () => diagnostics().map(({ line, message }) => [line, /\(([^)]+)\)/.exec(message)?.[1]])
})()
test("resolves t() and msg() keys in the nearest messages folder and flags every language whose words run long", () => {
  expect(resolvesKeys()).toEqual([
    [1, "save in es"],
    [2, "orders.remind in en"],
    [3, "resources.orders.actions.markPaid in en"],
    [3, "save in es"],
  ])
})

const keysOptions = [
  lint(
    (folder) => ({ "eskais/action-label": ["error", { messages: [`${folder}/copy`] }] }),
    `export const A = () => <Button>{t("orders.remind")}</Button>`,
    "src/a.tsx",
    { "copy/en.json": JSON.stringify({ orders: { remind: "Send the customer a payment reminder" } }) },
  ),
  lint(
    { "eskais/action-label": ["error", { messages: false }] },
    `export const A = () => <Button>{t("orders.remind")}</Button>`,
    "src/a.tsx",
    catalogs,
  ),
  lint(
    { "eskais/action-label": ["error", { translators: ["text"], allow: ["Send the customer a payment reminder"] }] },
    `export const A = () => <Button>{text("orders.remind")}</Button>
export const B = () => <Button>{text("resources.orders.actions.markPaid")}</Button>`,
    "src/a.tsx",
    catalogs,
  ),
] as const
test("takes the catalog folders, can turn keys off, and takes other translators and the allow-list", () => {
  expect(keysOptions[0]().map(({ line }) => line)).toEqual([1])
  expect(keysOptions[1]()).toEqual([])
  expect(keysOptions[2]().map(({ line, message }) => [line, /\(([^)]+)\)/.exec(message)?.[1]])).toEqual([
    [2, "resources.orders.actions.markPaid in en"],
  ])
})
