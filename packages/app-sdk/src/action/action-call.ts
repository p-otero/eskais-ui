/** The key of an action's own call: only App SDK's run path reaches it, after the input, the checks and the confirmation. */
export const actionCall: unique symbol = Symbol("actionCall")

/** The key of an action's runs in flight, by caller: a second identical call joins the first. */
export const actionFlights: unique symbol = Symbol("actionFlights")

/** A run in flight: what it was called with, and how it ends. */
export type Flight<R> = { readonly print: string | undefined; readonly promise: Promise<R> }

/** The key of an action controller's run that rejects with the failure: only App SDK's own parts reach it. */
export const actionAttempt: unique symbol = Symbol("actionAttempt")

/** The key of an actor's run that rejects with the failure: only App SDK's own parts reach it. */
export const actorAttempt: unique symbol = Symbol("actorAttempt")

/** An actor's operations and how it reads the rows of an `on` given as ids: what the app's agent tools reach. */
export const actorOperations: unique symbol = Symbol("actorOperations")

/** The key of an action's check: apps ask `app.as(user).check(action, { on })`, the package's parts `checkAction`. */
export const actionCheck: unique symbol = Symbol("actionCheck")
