import { defineAction, type Action } from "../action/action.ts"
import type { OutcomeReply } from "../action/action-outcome.ts"
import { tokenParam, type ParamCodec } from "../codec/params.ts"
import { assumeType } from "../core/assume.ts"
import { ActionScope, Idempotency, RelationKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { isRecord, isString } from "../core/guards.ts"
import { unavailableError } from "../core/decision.ts"
import type { AssigneeLabels } from "../core/workflow-labels.ts"
import { assigneeEn } from "../i18n/catalog-en-features.ts"
import { localeOr, registerEnglish } from "../i18n/current-locale.ts"
import { assigneeLabelsOf } from "../i18n/workflow-messages.ts"
import { lookup, msg, type Locale, type Text } from "../i18n/locale.ts"
import { relatedIdOf } from "../resource/related.ts"
import type { AnyResource, Option, OptionDef } from "../resource/resource-types.ts"
import type { CanAnswer, CanContext } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import { writesOf } from "../core/service-writes.ts"

const english = { assignee: assigneeEn }

/** A filter's values for the signed-in user and for nobody; `tokens` names them in the query. */
export const AssigneeToken = { me: "me", none: "none" } as const
export type AssigneeToken = (typeof AssigneeToken)[keyof typeof AssigneeToken]

export type AssigneeOptions<T, Key extends keyof T & string, UserId> = {
  /** Read when "Assign to me" runs, so the resource's columns and filters can use the helper. */
  resource: () => AnyResource
  /** The row's field holding the user's id, or `null`. */
  key: Key
  /** The signed-in user's id. Default `user.id`. */
  me?: (user: unknown) => UserId | undefined
  /** How a filter's or a form's text reads as a user's id. Default the text: then `UserId` is `string`. */
  parse?: (raw: string) => UserId
  /** What the query writes for each token. Default `me` and `none`. */
  tokens?: Partial<Readonly<Record<AssigneeToken, string>>>
  /** Who may "Assign to me", before it asks whether the row is already theirs: `({ has }) => has(Permission.x)`. */
  can?: ((context: CanContext) => CanAnswer) | undefined
  /** Default the service's update of `key`, with the row's version. */
  write?: (row: T, user: UserId, context: CallContext) => Promise<unknown>
  /** Default `assignee.assigned`; `false` shows no toast. */
  success?: OutcomeReply<unknown, T, void, typeof ActionScope.row>
}

export type Assignee<T, F, Key extends keyof T & keyof F & string, UserId> = {
  /** What `defineAssignee` was given. */
  readonly options: AssigneeOptions<T, Key, UserId>
  readonly resource: () => AnyResource
  readonly key: Key
  /** `<resource>.assignToMe`: refused without a signed-in user and when it's already theirs. */
  readonly assignToMe: Action<T, void, unknown>
  /** The tokens as the query writes them; other values pass through. */
  readonly param: ParamCodec<string>
  /** "Me", "Unassigned", then the users: a filter's options, in the app's language unless given a `locale`. */
  filterOptions(users: readonly Option[], locale?: Locale): Option[]
  /** "Unassigned" as `""`, then the users: a form's options; `value` reads `""` back as `null`. */
  fieldOptions(users: readonly Option[], locale?: Locale): Option[]
  /** A form's or a select's value: `""`, `null` and the `none` token are `null`; anything else a user's id. */
  value(raw: unknown): UserId | null
  /** A filter's value as the backend reads it: `me` is the session's user, `none` is `null`, absent is `undefined`. */
  resolve(raw: unknown, session: Session | undefined): UserId | null | undefined
  /** The filter with `key` resolved, for a backend that doesn't know the tokens. */
  filterFor<Filter>(filter: Filter, session: Session | undefined): Filter
  meOf(session: Session | undefined): UserId | undefined
  isMine(row: T, session: Session | undefined): boolean
  /** The user's name, or "Unassigned". */
  text(name: string | undefined | null, locale?: Locale): string
}

const wordsOf = (locale: Locale | undefined): AssigneeLabels => assigneeLabelsOf(localeOr(locale))

const userId = (user: unknown): unknown => (isRecord(user) ? user.id : undefined)

const isBlank = (value: unknown) => value === undefined || value === null || value === ""

const same = (left: unknown, right: unknown) => !isBlank(left) && !isBlank(right) && String(left) === String(right)

/** What a field to a user reads as when it's empty: `column: { empty: unassigned }`. */
export const unassigned: Text = (_t, locale) => {
  registerEnglish(english)
  return wordsOf(locale).unassigned
}

/** Me and Unassigned, for the filter of a field to a user: `filter: { tokens: assigneeTokens }`. */
export const assigneeTokens: readonly OptionDef[] = [
  {
    value: AssigneeToken.me,
    label: (_t, locale) => {
      registerEnglish(english)
      return wordsOf(locale).me
    },
  },
  { value: AssigneeToken.none, label: unassigned },
]

/**
 * A nullable reference to a user, declared once: the filter's Me and Unassigned with the query's tokens, the form's
 * `null`, the "Unassigned" cell and an "Assign to me" action, with the current user from the session.
 */
export function defineAssignee<T, F = Record<string, unknown>>() {
  return <const Key extends keyof T & keyof F & string, UserId = string>(
    options: AssigneeOptions<T, Key, UserId>,
  ): Assignee<T, F, Key, UserId> => assigneeOf<T, F, Key, UserId>(options)
}

function assigneeOf<T, F, Key extends keyof T & keyof F & string, UserId>(
  options: AssigneeOptions<T, Key, UserId>,
): Assignee<T, F, Key, UserId> {
  registerEnglish(english)
  const { resource, key } = options
  const tokens = { [AssigneeToken.me]: AssigneeToken.me, [AssigneeToken.none]: AssigneeToken.none, ...options.tokens }
  // Workaround: without `parse` an id is its text, and `UserId` defaults to `string`.
  const parse = options.parse ?? ((raw: string) => assumeType<UserId>(raw))
  const meOfUser = (user: unknown): UserId | undefined => {
    if (options.me) return options.me(user)
    const id = userId(user)
    return id === undefined || id === null ? undefined : parse(String(id))
  }
  const meOf = (session: Session | undefined): UserId | undefined => meOfUser(session?.user)
  const relationToUser = () =>
    Object.values(resource().relations).find(
      (relation) => relation.kind === RelationKind.belongsTo && (relation.from ?? relation.key) === key,
    )
  const current = (row: T | undefined): unknown => {
    if (!isRecord(row)) return undefined
    const relation = relationToUser()
    return relation?.kind === RelationKind.belongsTo
      ? relatedIdOf({ from: key, key: relation.key, target: relation.target }, row)
      : row[key]
  }
  const sentKey = () => {
    const relation = relationToUser()
    return relation?.kind === RelationKind.belongsTo ? relation.key : key
  }
  const isMine = (row: T, session: Session | undefined) => same(current(row), meOf(session))
  const write =
    options.write ??
    ((row: T, user: UserId, context: CallContext): Promise<unknown> => {
      const target = resource()
      return writesOf(target.service).update(
        target.idOf(row),
        { [sentKey()]: user },
        { ...context, version: target.versionOf(row) },
      )
    })

  let made: Action<T, void, unknown> | undefined

  const assignToMeAction = (): Action<T, void, unknown> => {
    if (made) return made
    const owner = resource()
    const assignToMeId = `${owner.key}.assignToMe`
    made = defineAction<T, void, unknown, never, typeof ActionScope.row>(owner, {
      id: assignToMeId,
      label: (_t, locale) => lookup(locale, `resources.${owner.key}.actions.assignToMe`) ?? wordsOf(locale).assignToMe,
      scope: ActionScope.row,
      can: ({ has, user, row }) => {
        const given = options.can?.({ has, user })
        if (given !== undefined && given !== true) return given
        const me = meOfUser(user)
        if (me === undefined) return { allowed: false, reason: (_t, locale) => wordsOf(locale).signedOut }
        if (same(current(row), me)) return { allowed: false, reason: (_t, locale) => wordsOf(locale).alreadyYours }
        return true
      },
      run: async (row, _input, context) => {
        const me = meOf(context.session)
        if (me === undefined) throw unavailableError(assignToMeId, wordsOf(undefined).signedOut)
        return write(row, me, context)
      },
      idempotency: Idempotency.idempotent,
      success: options.success ?? msg("assignee.assigned"),
    })
    return made
  }

  const value = (raw: unknown): UserId | null => {
    if (isBlank(raw) || raw === AssigneeToken.none || raw === tokens.none) return null
    return parse(isString(raw) ? raw : String(raw))
  }

  const resolve = (raw: unknown, session: Session | undefined): UserId | null | undefined => {
    if (raw === undefined || raw === "") return undefined
    if (raw === AssigneeToken.me || raw === tokens.me) return meOf(session) ?? null
    return value(raw)
  }

  function filterFor<Filter>(filter: Filter, session: Session | undefined): Filter {
    const sent = sentKey()
    if (!isRecord(filter) || !(sent in filter)) return filter
    const resolved = resolve(filter[sent], session)
    return { ...filter, [sent]: resolved === undefined ? filter[sent] : resolved }
  }

  return {
    options,
    resource,
    key,
    get assignToMe() {
      return assignToMeAction()
    },
    param: tokenParam(tokens),
    filterOptions: (users, locale) => [
      { value: AssigneeToken.me, label: wordsOf(locale).me },
      { value: AssigneeToken.none, label: wordsOf(locale).unassigned },
      ...users,
    ],
    fieldOptions: (users, locale) => [{ value: "", label: wordsOf(locale).unassigned }, ...users],
    value,
    resolve,
    filterFor,
    meOf,
    isMine,
    text: (name, locale) => (isBlank(name) ? wordsOf(locale).unassigned : String(name)),
  }
}
