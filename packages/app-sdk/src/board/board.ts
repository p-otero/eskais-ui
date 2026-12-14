import type { Action } from "../action/action.ts"
import { assumeType } from "../core/assume.ts"
import { ColumnKind, ResourceAction } from "../core/constants.ts"
import type { CallContext, CheckContext } from "../core/contracts.ts"
import { firstRefusal, refuse, type Allowed } from "../core/refusal.ts"
import { packageText } from "../i18n/app-locale.ts"
import { isRecord } from "../core/guards.ts"
import { linesTotal, linesTotalText } from "../forms/lines.ts"
import { format } from "../i18n/fmt.ts"
import type { Locale } from "../i18n/locale.ts"
import { amountText } from "../money/amount-text.ts"
import type { RegisteredOperation } from "../permissions/permissions.ts"
import type { Path, ResolvedColumn, Resource, ToneName } from "../resource/resource-types.ts"
import { valueLabelsIn } from "../resource/resource-relations.ts"
import { valueAt } from "../services/memory-query.ts"
import { defineValues, type AnyValues, type Values } from "../values/values.ts"
import type { ViewOptions } from "../view/view.ts"
import {
  defineWorkflow,
  type MoveInput,
  type TransitionDef,
  type TransitionInputs,
  type TransitionRequest,
  type Workflow,
} from "../workflow/workflow.ts"

/** What a board's `run` gets besides the card and the column: the call's context, and what the column asked. */
export type BoardMoveContext = CallContext & { readonly input: unknown }

/**
 * What a move into one column adds, as a workflow's transition says it: an `input` asked in a dialog first, a
 * confirmation, a rule (`when`), an endpoint of its own.
 */
export type BoardMoveInto<T, V extends string = string> = Omit<TransitionDef<T, V, unknown>, "from" | "to" | "run">

/** How a board's cards move when it isn't given a `defineWorkflow`. */
export type BoardMoveOptions<T, V extends string = string> = {
  /** By column, the columns its cards may go to; every other column by default. */
  allowed?: Readonly<Partial<Record<V, readonly V[]>>>
  /** Asked of the session for every move; by default the resource's `update` on the card. */
  requires?: RegisteredOperation
  /**
   * By column, what a move into it asks or checks first: `{ lost: { input: z.object({ reason: z.string().min(1) }) } }`
   * opens a dialog for the reason after a drag, a key or the card's menu, and cancelling it leaves the card where it was.
   */
  into?: Readonly<Partial<Record<V, BoardMoveInto<T, V>>>>
  /** The endpoint a move goes to, `{ path: "{id}/move" }`: the body is the column by `groupBy`'s name, then the input. */
  request?: TransitionRequest<T, V>
  /** The move itself; by default the service's update of `groupBy`, with the card's version. */
  run?: (row: T, to: V, context: BoardMoveContext) => Promise<unknown>
}

export type BoardOptions<T, F, V extends string> = {
  /** Default `<resource>.board`. */
  id?: string
  /** The field whose value is the card's column. */
  groupBy: keyof T & string
  /**
   * The columns, in order, with their labels and tones (`defineValues`). Default the workflow's states, else the
   * `values` of the resource's column or field named `groupBy`, else that field's enum in the schema, with its labels
   * from `valueLabels` or the catalog and its column's `tones`.
   */
  columns?: Values<V>
  /** The fields under each card's title, by key: their column's label and kind render them. */
  card?: readonly (Path<T> | (string & {}))[]
  /** A field added up under each column's title, as its column prints it: `"amount"` with `ColumnKind.currency`. */
  total?: Path<T>
  /** The most cards a column holds: a card from elsewhere can't enter a full column. */
  wipLimits?: Readonly<Partial<Record<V, number>>>
  /** A `defineWorkflow` over `groupBy`, or which columns go to which. */
  // oxlint-disable-next-line typescript/no-explicit-any -- a workflow's transition inputs aren't part of the board's type; it moves through `move`
  move?: Workflow<T, V, any> | BoardMoveOptions<T, V>
  /** Its filters and search, in the URL like a list's (`defineView`). */
  view?: ViewOptions<F>
  /** The most cards it reads. Default 500. */
  limit?: number
}

export type BoardColumn = {
  readonly value: string
  readonly label: string
  readonly tone: ToneName | undefined
  /** The most cards it holds, from `wipLimits`. */
  readonly wipLimit: number | undefined
}

/** What a move is checked with: the cards on the board now, for the WIP limits. */
export type BoardCheckContext<T> = CheckContext & { rows?: readonly T[] | undefined }

export type Board<T, F = Record<string, unknown>, Id = unknown> = {
  readonly id: string
  readonly options: BoardOptions<T, F, string>
  readonly resource: Resource<T, Id, F>
  readonly field: string
  readonly limit: number
  readonly workflow: Workflow<T, string, TransitionInputs>
  /** The workflow's `move`, `{ to }`: optimistic, refused with why. */
  readonly move: Action<T, MoveInput, unknown>
  /** `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached. */
  in(locale: Locale | undefined): Board<T, F, Id>
  columns(): readonly BoardColumn[]
  /** `undefined` for a card in no column. */
  columnOf(row: T): string | undefined
  /** Every column's cards, in order; a card in no column is left out. */
  group(rows: readonly T[]): Readonly<Record<string, readonly T[]>>
  /** The resource's columns the card shows, in `card`'s order. */
  cardFields(): readonly ResolvedColumn<T>[]
  /**
   * The `total` field's label and the sum of `rows` as its column prints it, one per currency: "€12.00 and $5.00".
   * `undefined` without a `total`.
   */
  totalOf(rows: readonly T[]): { readonly label: string; readonly text: string } | undefined
  /**
   * Whether the card may go to the column: the resource's `update` on it, the workflow's way there and, with the
   * board's `rows`, the column's WIP limit.
   */
  checkMove(row: T, to: string, context?: BoardCheckContext<T>): Allowed
}

const isWorkflow = <T, V extends string>(
  // oxlint-disable-next-line typescript/no-explicit-any -- as `BoardOptions.move`
  move: Workflow<T, V, any> | BoardMoveOptions<T, V> | undefined,
  // oxlint-disable-next-line typescript/no-explicit-any -- as above
): move is Workflow<T, V, any> => move !== undefined && "checkMove" in move

function enumValues<T, Id, F>(resource: Resource<T, Id, F>, key: string): Values | undefined {
  const values = resource.properties().find((property) => property.key === key)?.enum
  if (!values) return undefined
  const labels = valueLabelsIn(resource.options, key)
  const tones = resource.options.columns?.find((entry) => entry.key === key)?.tones
  return defineValues<Record<string, string>>(Object.fromEntries(values.map((value) => [value, value])), {
    messages: `resources.${resource.key}.values.${key}`,
    ...(labels ? { labels } : {}),
    ...(tones ? { tones } : {}),
  })
}

function columnValues<T, Id, F, V extends string>(
  resource: Resource<T, Id, F>,
  options: BoardOptions<T, F, V>,
): Values<V> {
  if (options.columns) return options.columns
  if (isWorkflow(options.move)) return options.move.states
  const column = resource.options.columns?.find((entry) => entry.key === options.groupBy)
  const field = resource.options.fields?.find((entry) => "key" in entry && entry.key === options.groupBy)
  const found: AnyValues | undefined =
    column?.values ?? (field && "values" in field ? field.values : undefined) ?? enumValues(resource, options.groupBy)
  if (found) return found
  throw new TypeError(
    `The board over "${resource.key}" needs its columns: "${options.groupBy}" isn't an enum in the schema, so pass \`columns: defineValues(…)\`, a workflow, or \`values\` on its column.`,
  )
}

function builtWorkflow<T, Id, F, V extends string>(
  resource: Resource<T, Id, F>,
  field: keyof T & string,
  states: Values<V>,
  move: BoardMoveOptions<T, V>,
): Workflow<T, V, TransitionInputs> {
  const list = states.list
  const { run, into } = move
  const transitions = Object.fromEntries(
    list.map((to): [string, TransitionDef<T, V, unknown>] => {
      return [
        to,
        {
          from: list.filter((from) => from !== to && (move.allowed?.[from]?.includes(to) ?? true)),
          to,
          requires: move.requires ?? false,
          ...into?.[to],
          ...(run
            ? { run: (row: T, input: unknown, context: CallContext) => run(row, to, { ...context, input }) }
            : {}),
        },
      ]
    }),
  )
  return defineWorkflow<T, Id, F, V, TransitionInputs>({
    resource,
    field,
    states,
    transitions,
    ...(move.request === undefined ? {} : { request: move.request }),
    ...(move.requires === undefined
      ? { when: (row: T, session) => resource.check(ResourceAction.update, row, { session }) }
      : {}),
  })
}

/**
 * A kanban over a resource: a column per value of `groupBy`, each card a record. A move is the workflow's `move`, a
 * real update: optimistic, put back on failure, refused with why (the resource's `update`, the way there, a full
 * column). `ResourceBoard` renders it; `useBoard` reads its cards.
 */
export function defineBoard<T, Id, F, V extends string = string>(
  resource: Resource<T, Id, F>,
  options: BoardOptions<NoInfer<T>, NoInfer<F>, V>,
): Board<T, F, Id> {
  const states = columnValues(resource, options)
  const workflow: Workflow<T, string, TransitionInputs> = isWorkflow(options.move)
    ? options.move
    : builtWorkflow(resource, options.groupBy, states, options.move ?? {})
  const id = options.id ?? `${resource.key}.board`
  const field = options.groupBy
  const keys = new Set(options.card ?? [])
  const limits: Readonly<Partial<Record<string, number>>> = options.wipLimits ?? {}

  const localized = new WeakMap<Locale, Board<T, F, Id>>()

  function make(locale: Locale | undefined): Board<T, F, Id> {
    const words = states.in(locale)
    const flow = workflow.in(locale)
    const local = resource.in(locale)
    const columns = (): BoardColumn[] =>
      words.list.map((value) => ({
        value,
        label: words.label(value),
        tone: words.tone(value),
        wipLimit: limits[value],
      }))
    const columnOf = (row: T) => words.parse(row[field])
    return {
      id,
      // Workaround: `V` types the caller's column names only; the board reads them as strings, and a `run` that takes
      // a `V` is only ever called with one of the columns.
      options: assumeType<BoardOptions<T, F, string>>(options),
      resource: local,
      field,
      limit: options.limit ?? 500,
      workflow: flow,
      move: flow.move,
      locale,
      in: (next) => {
        if (!next) return definition
        const known = localized.get(next)
        if (known) return known
        const fresh = make(next)
        localized.set(next, fresh)
        return fresh
      },
      columns,
      columnOf,
      group(rows) {
        const lists: Record<string, T[]> = Object.fromEntries(words.list.map((value) => [value, []]))
        for (const row of rows) {
          const column = columnOf(row)
          if (column !== undefined) lists[column]?.push(row)
        }
        return lists
      },
      cardFields: () => local.columns([...keys]),
      totalOf(rows) {
        const [column] = options.total === undefined ? [] : local.columns([options.total])
        if (!column) return undefined
        const fmt = format(locale ?? "en")
        const amount = (row: unknown) => Number(valueAt(row, column.key) ?? 0)
        const { label, currency, minorUnits = false } = column
        const money = { amount, minorUnits, ...(currency === undefined ? {} : { currency }) }
        const text =
          column.kind === ColumnKind.currency
            ? linesTotalText(
                rows.flatMap((row) => (isRecord(row) ? [row] : [])),
                money,
                { fmt },
              )
            : amountText(fmt, { ...column, kind: ColumnKind.number }, linesTotal(rows, amount))
        return { label, text }
      },
      checkMove(row, to, context = {}) {
        const { rows, ...check } = context
        const limit = limits[to]
        const held = rows?.filter((each) => columnOf(each) === to && each !== row).length ?? 0
        const full =
          limit !== undefined && rows !== undefined && columnOf(row) !== to && held >= limit
            ? refuse(packageText("refusals.columnFull", { column: words.label(to), limit }, locale))
            : true
        return firstRefusal(local.check(ResourceAction.update, row, check), flow.checkMove(row, to, check), full)
      },
    }
  }

  const definition = make(undefined)
  return definition
}
