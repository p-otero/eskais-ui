/** The modules to import with an app's, so that what they share is one copy, by the name each is reported by. */
export type Beside = Readonly<Record<string, string>>

/** An app's module and the ones beside it, with what stopped each one that can't be imported. */
export type ModuleGroup = {
  readonly module: unknown
  readonly beside: Readonly<Record<string, unknown>>
  readonly unread: Readonly<Record<string, string>>
}

/** What still imports sources of the project after its module, as a language's words do: it runs while they can be read. */
export type Settle = (group: ModuleGroup) => Promise<void>
