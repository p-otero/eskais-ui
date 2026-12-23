import { withMoney } from "../../money/app-money.ts"
import type { TypeRules } from "../field-rules.ts"
import { saidOf } from "../field-said.ts"
import { isWhole } from "../field-whole.ts"
import { numberIssues, numberJson } from "./number-rules.ts"

export const moneyRules: TypeRules = {
  issues: (field, value, path) => numberIssues(saidOf(field), value, path),
  json: (field) => numberJson(saidOf(field), isWhole(field)),
  money: withMoney,
}
