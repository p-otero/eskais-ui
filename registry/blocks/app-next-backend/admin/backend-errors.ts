import { defineErrors } from "@eskais/app-sdk"

import { account } from "./account"

export const errors = defineErrors({ reauthenticate: account.reauthenticate })
