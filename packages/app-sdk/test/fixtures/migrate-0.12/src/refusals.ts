import { isApprovalRefusal, isRefusal, isRefusal as refused, type Allowed as Answer } from "@eskais/app-sdk"
import * as sdk from "@eskais/app-sdk"

export const blocked = (answer: unknown) => isRefusal(answer)
export const open = (answer: unknown) => !refused(answer)
export const waiting = (error: unknown) => isApprovalRefusal(error)
export const spaced = (answer: unknown) => sdk.isRefusal(answer)
export const answer: Answer = true
