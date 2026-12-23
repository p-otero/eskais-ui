import {
  choiceField,
  dateField,
  flagField,
  groupField,
  linesField,
  moneyField,
  numberField,
  relationField,
  relationToField,
  tagsField,
  textField,
  withUi,
} from "../../src/index.ts"

const drawsNothing = {
  cell: () => null,
  control: { load: () => Promise.resolve({ default: () => null }) },
  filter: () => null,
}

export const choice = withUi(choiceField, drawsNothing)
export const date = withUi(dateField, drawsNothing)
export const flag = withUi(flagField, drawsNothing)
export const group = withUi(groupField, drawsNothing)
export const lines = withUi(linesField, drawsNothing)
export const money = withUi(moneyField, drawsNothing)
export const number = withUi(numberField, drawsNothing)
export const relation = withUi(relationField, drawsNothing)
export const relationTo = withUi(relationToField, drawsNothing)
export const tags = withUi(tagsField, drawsNothing)
export const text = withUi(textField, drawsNothing)
