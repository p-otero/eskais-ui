import { JsonType } from "../../core/constants.ts"
import { isNumber, isString } from "../../core/guards.ts"
import { invalid } from "../field-issues.ts"
import { stringJson, type TypeRules } from "../field-rules.ts"
import { choosesNumbers, listIn, saidOf, valuesIn, type FieldSaid } from "../field-said.ts"

const choicesIn = (said: FieldSaid): readonly (string | number)[] | undefined =>
  valuesIn(said)?.list ?? listIn(said)?.map((option) => option.value)

export const choiceRules: TypeRules = {
  issues(field, value, path) {
    const values = choicesIn(saidOf(field))
    const isKnown = values === undefined ? isString(value) || isNumber(value) : values.some((each) => each === value)
    return isKnown ? [] : invalid(path)
  },
  json(field) {
    const said = saidOf(field)
    const values = choicesIn(said)
    return values === undefined
      ? stringJson
      : { ...(choosesNumbers(field) ? { type: JsonType.number } : stringJson), enum: [...values] }
  },
}
