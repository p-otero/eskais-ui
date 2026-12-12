# Migrating App SDK to 0.3

0.3 of Eskais UI comes with a new version of `@eskais/app-sdk`, the one its blocks pin. It drops every name that was marked `@deprecated` and gives each idea one name. Nothing accepts an old name any more. The components' renames are in `migrating-0.3.md` of the `eskais-ui` skill.

1. Update the package and every `resource-*`, `nav-*` and `server-data` item together: the blocks of one version don't fit the package of another.
2. Run the type check, which finds almost every row below. Search by hand for names in plain JavaScript and in options built away from their type.
3. Run `npx app-sdk check`.

Catalog keys, agent action names, URLs, saved views, drafts, settings, cookies and what the services send and read don't change, except that a session's `organization` is no longer read (see "Session").

## Arguments are options

A method's context is an object, so a call says what each value is.

| Before                                                   | After                                                                 |
| -------------------------------------------------------- | --------------------------------------------------------------------- |
| `action.check(target, session, notAllowed)`              | `action.check(target, { session, notAllowed })`                       |
| `resource.check(action, row, session, notAllowed)`       | `resource.check(action, row, { session, notAllowed })`                |
| `permissions.for(resource).check(op, target, "text")`    | `permissions.for(resource).check(op, target, { notAllowed: "text" })` |
| `nav.checkPath(path, session, notAllowed)`               | `nav.checkPath(path, { session, notAllowed })`                        |
| `workflow.steps(row, session, notAllowed)`               | `workflow.steps(row, { session, notAllowed })`                        |
| `workflow.canMove(row, to, session, notAllowed)`         | `workflow.checkMove(row, to, { session, notAllowed })`                |
| `resource.sourceFor(session, { paths, context })`        | `resource.sourceFor({ session, paths, context })`                     |
| `account.read(backend, signal)`                          | `account.read({ backend, signal })`                                   |
| `view.views.save(label, context, { shared, isDefault })` | `view.views.save(label, { ...context, shared, isDefault })`           |
| `view.attach(router)`                                    | `view.attach({ router })`                                             |
| `idleTimeout.attach(target)`                             | `idleTimeout.attach({ target })`                                      |
| `nav.withRouter(router)`                                 | `nav.attach({ router })`, or `defineNav({ router })`                  |
| `defineNav({ session })`                                 | `nav.attach({ session })`, or the `DataLayer`'s `session`             |
| `upload.prepare(file, signal)`                           | `upload.prepare(file, { signal })`                                    |
| `useDocumentTitle(nav, path, false)`                     | `useDocumentTitle(nav, path, { enabled: false })`                     |
| `useIdleHold(name, active, holds)`                       | `useIdleHold(name, { enabled: active, holds })`                       |
| `useCapability(capability, subject, target)`             | `useCapability(capability, subject, { target })`                      |
| `useActionDialog(action, { target, ...options })`        | `useActionDialog(action, target, options)`                            |

## States of work

| Where                                           | Before               | After                         |
| ----------------------------------------------- | -------------------- | ----------------------------- |
| `useAction`, `useActionForm`, `useEditConflict` | `pending`            | `isPending`                   |
| `useThread`                                     | `isPosting`          | `isPending`                   |
| `useSettings` and a settings' snapshot          | `saving`             | `isPending`                   |
| `useUpload` and an upload queue's snapshot      | `busy`               | `isPending`                   |
| `useCapability`, `capability.state`             | `enabled`            | `allowed === true`            |
| An upload's item                                | `item.state`         | `item.status`                 |
| A job's run                                     | `run.state`          | `run.status`                  |
| `useIdleTimeout` and an idle timeout's snapshot | `phase`, `IdlePhase` | `status`, `IdleStatus`        |
| `useNav`, `useDraft`, `useView`                 | `.snapshot.path`…    | the fields directly: `.path`… |
| `useWorkflow`                                   | `transitions`        | `steps`                       |

## Definitions

| Where                              | Before                                                                             | After                                              |
| ---------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------- |
| `defineCapability`                 | `requires: (subject, session) => …`                                                | `can: (subject, session) => …`                     |
| `defineCapability`                 | `permission: "orders.write"`                                                       | `requires: "orders.write"`                         |
| `defineShortcuts`                  | `when`                                                                             | `can`                                              |
| `defineFlow`                       | `onComplete`                                                                       | `run`                                              |
| `defineFlow`                       | `flow.start(options)`, `FlowStartOptions`                                          | `flow.open(options)`, `FlowOpenOptions`            |
| A flow's run                       | `run.guard(router, ask)`                                                           | `run.attach({ router, ask })`                      |
| `defineDraft`                      | `draft.guard(router, ask)`, `draft.watch(sources)`, `DraftSources`                 | `draft.attach({ router, ask, … })`                 |
| `defineJob`                        | `job.canCancel(key)`                                                               | `job.checkCancel(key) === true`                    |
| `defineJob`                        | `job.runs()`                                                                       | `job.getSnapshot().runs`                           |
| `defineLive`                       | `live.connect(options)`, `LiveConnection`, `LiveConnectOptions`                    | `live.open(options)`, `LiveRun`, `LiveOpenOptions` |
| `defineUpload`                     | `upload.check(files)`                                                              | `upload.partition(files)`                          |
| `defineUpload`                     | `upload.checkSize(file)`                                                           | `upload.issueOf(file)`                             |
| `defineUpload`                     | `upload.queue(options)`                                                            | `upload.open(options)`                             |
| An upload queue, `useUpload`       | `onDone`                                                                           | `onSuccess`                                        |
| Upload options                     | `code: "es"`                                                                       | `locale` (a `Locale`)                              |
| `defineSettings`, `CookieSettings` | `key`, `SettingsIdentity`, `settingsIdOf`                                          | `id`                                               |
| `defineConsent`                    | `consent.document`                                                                 | `consent.id`; the stored record keeps `document`   |
| `defineQueryCodec`                 | `codec.grammar`                                                                    | `codec.options`                                    |
| `defineAssignee`                   | `assignee(…)`                                                                      | `defineAssignee(…)`                                |
| `listAll`, `useResourceOptions`    | `max`, `listAllMax`                                                                | `limit`, `listAllLimit`                            |
| `useResourceCount`                 | `refetchInterval: 30_000`                                                          | `refresh: { interval: 30_000 }`                    |
| `sessionHolds`                     | `names()`                                                                          | `getSnapshot()`                                    |
| A tab channel                      | `channel.subscribe(listener)`, `onTabMessage(channel, listener)`, `TabChannelLike` | `channel.onMessage(listener)`, `TabChannel`        |
| `useDialogs().confirm`             | `destructive: true`                                                                | `tone: "destructive"` (`Tone.destructive`)         |
| A `defineValues` in a component    | `useValues(values)`                                                                | `useLocalized(values)`                             |

An action's `label` and its `confirm`'s texts may be a function of the row and the locale: `(row, locale) => …`. A function that took the translator, `(t) => t("orders.close")`, is now `msg("orders.close")`, or `(row, locale) => locale.t("orders.close")`.

## Session

The tenant is `tenant` everywhere: `organization` is gone from `createSession`, `fromCasl`, `permissions.session`, `SessionPayload`, `session.organization` and the better-auth adapter. A backend that still answers `organization` is mapped in the app, where it builds the session:

```ts
import { createSession } from "@eskais/app-sdk"

type BackendSession = { user: { id: string; name: string }; organization: string }

export const sessionOf = ({ user, organization }: BackendSession) => createSession({ user, tenant: organization })
```

The better-auth adapter reads better-auth's active organization as `tenant` on its own.

## Language

| Where                                     | Before                                                 | After                                                                                             |
| ----------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `DataLayer`                               | `labels={dataLabelsEs}`                                | `locale={locale}`, a `defineLocale("es", { base: esCatalog })`                                    |
| `useDataLayer()`                          | `i18n` (the `Locale`), `locale` (its code)             | `locale` (the `Locale`), `localeCode`                                                             |
| `useLocale()`                             | `i18n`                                                 | `locale`; `code` stays                                                                            |
| `LocaleProvider`                          | `locales={{ en, es }}`                                 | `locales={defineLocales({ locales: [en, es], default: "en" })}`                                   |
| `nextLocale` (`next/server`)              | `{ supported, fallback, cookie }`, `NextLocaleOptions` | `{ locales }`, the app's `defineLocales(…)`, whose `persist` has the cookie; `NextLocalesOptions` |
| `navPage`, `resourcePage` (`next/server`) | `labels`                                               | `locale`                                                                                          |

## Types and exports

| Before                                            | After                                                 |
| ------------------------------------------------- | ----------------------------------------------------- |
| `ActionDialogOptions`, `ActionFormOptions`        | `UseActionDialogOptions`, `UseActionFormOptions`      |
| `CapabilityHookOptions`                           | `UseCapabilityOptions`                                |
| `DocumentTitleOptions`, `IdleHoldOptions`         | `UseDocumentTitleOptions`, `UseIdleHoldOptions`       |
| `EditConflictOptions`, `JobsOptions`              | `UseEditConflictOptions`, `UseJobsOptions`            |
| `NewRowsCountOptions`, `NotificationsHookOptions` | `UseNewRowsCountOptions`, `UseNotificationsOptions`   |
| `ResourceCountOptions`, `ResourceFeedOptions`     | `UseResourceCountOptions`, `UseResourceFeedOptions`   |
| `ResourceHistoryOptions`, `ResourceListOptions`   | `UseResourceHistoryOptions`, `UseResourceListOptions` |
| `ResourceOptionsRead`                             | `UseResourceOptionsOptions`                           |
| `ThreadHookOptions`, `UsePollOptions`             | `UseThreadOptions`, `UsePollUntilOptions`             |

## Behaviour

`useResourceMutations` and `resourceWriter` ask `resource.check` before they write. A create, update, remove or restore the session may not make now fails with an `AppActionRefusedError` and the rule's reason, without calling the service. The rule gets the record when the cache holds it and no record otherwise, so a `can` that reads the row must answer for `undefined` too. A test or a script that wrote without permission needs a session that has it.

The French, German and Portuguese catalogs are beta: no native speaker has reviewed them yet, so their wording may change; their keys are stable.
