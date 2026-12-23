"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { DecisionKind } from "@eskais/app-sdk"
import { ThreadMessageKind, type Thread, type ThreadMessage } from "@eskais/app-sdk/features"
import { dataLabelsOf, threadLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useErrorText, useLabels } from "@eskais/app-sdk/react"
import { useThread, type ThreadState } from "@eskais/app-sdk/features/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useState, type SyntheticEvent } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldError } from "@/components/ui/field"
import { LoadingState } from "@/components/ui/loading-state"
import { RelativeTime } from "@/components/ui/relative-time"
import { resourceThread, type ResourceThreadHandle } from "@/components/ui/resource-thread-primitive"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Textarea } from "@/components/ui/textarea"
import { useNow } from "@/components/ui/use-now"
import { isOneOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const { Root: ThreadRoot } = createParts(resourceThread, { root: "div" })

const bodyPaths = new Set(["body", "text", "content", "message"])

type ThreadProps<P, Id, F> = {
  thread: Thread<P, Id, F>
  id: Id
  /** The record, for permission rules that read it, and for the conversation's name: "Conversation on Order 1042". */
  row?: P
  /** Messages per read. Default 30. */
  size?: number
  className?: string
}

type ResourceThreadProps<P, Id, F> = ThreadProps<P, Id, F> & {
  /** The composer under the messages. On by default. */
  composer?: boolean
}

type Failure = { field?: string; general?: string }

type ComposerState<P> = {
  kind: ThreadMessageKind
  setKind: (kind: ThreadMessageKind) => void
  text: string
  setText: (text: string) => void
  failure: Failure
  /** Why `kind` with `text` can't be posted now, or nothing. */
  refuse: (kind: string, text: string) => string | undefined
  /** Posts; on failure keeps the text, shows the reason and rejects with it. */
  send: (kind: ThreadMessageKind, text: string) => Promise<unknown>
  state: ThreadState<P>
}

function useComposer<P, Id, F>(thread: Thread<P, Id, F>, state: ThreadState<P>): ComposerState<P> {
  const { errors, locale } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const threadLabels = useLabels(threadLabelsOf)
  const errorText = useErrorText()
  const offered = thread.kinds.find((kind) => state.can(kind).kind === DecisionKind.allowed)
  const [chosen, setKind] = useState<ThreadMessageKind | undefined>(undefined)
  const kind = chosen ?? offered ?? thread.kinds[0] ?? ThreadMessageKind.reply
  const [text, setText] = useState("")
  const [failure, setFailure] = useState<Failure>({})
  const refuse = (wanted: string, body: string) => {
    if (!isOneOf(thread.kinds, wanted)) return threadLabels.notAllowed
    const allowed = state.can(wanted)
    if (allowed.kind !== DecisionKind.allowed) return allowed.reason
    if (state.isPending) return labels.loading
    if (body.trim() === "") return threadLabels.emptyMessage
    return undefined
  }
  const send = (wanted: ThreadMessageKind, body: string) => {
    setFailure({})
    return state.post({ kind: wanted, body }).then(
      () => {
        setText((now) => (now === body ? "" : now))
      },
      (error: unknown) => {
        if (error instanceof ActionRefusedError) {
          setFailure({ general: error.decision.reason })
          throw error
        }
        const failed = errors.classify(error)
        const texts = errors.fieldTexts(failed, locale, () => threadLabels.message)
        const field = Object.entries(texts).find(([path]) => bodyPaths.has(path))?.[1]
        const general = field === undefined ? errorText(failed) : undefined
        setFailure({ ...(field === undefined ? {} : { field }), ...(general === undefined ? {} : { general }) })
        throw new Error(field ?? general)
      },
    )
  }
  return { kind, setKind, text, setText, failure, refuse, send, state }
}

function Composer<P>({ composer, kinds }: { composer: ComposerState<P>; kinds: readonly ThreadMessageKind[] }) {
  const threadLabels = useLabels(threadLabelsOf)
  const text = threadLabels
  const { kind, state, failure } = composer
  const note = kind === ThreadMessageKind.note
  const allowed = state.can(kind)
  const refusal = allowed.kind === DecisionKind.allowed ? undefined : allowed.reason
  const submit = () => {
    if (composer.refuse(kind, composer.text) !== undefined) return
    composer.send(kind, composer.text).catch(() => undefined)
  }
  return (
    <form
      data-slot="resource-thread-composer"
      data-kind={kind}
      noValidate
      onSubmit={(event: SyntheticEvent<HTMLFormElement>) => {
        event.preventDefault()
        submit()
      }}
      className="flex flex-col gap-items rounded-surface border border-border px-inset-item py-inset-item data-[kind=note]:border-warning-border data-[kind=note]:bg-warning-soft"
    >
      {kinds.length > 1 ? (
        <SegmentedControl<ThreadMessageKind>
          aria-label={text.kind}
          value={kind}
          onValueChange={(next) => {
            if (next !== null) composer.setKind(next)
          }}
        >
          <SegmentedControlIndicator />
          {kinds.map((entry) => (
            <SegmentedControlItem key={entry} value={entry} disabled={state.can(entry).kind !== DecisionKind.allowed}>
              {entry === ThreadMessageKind.note ? text.note : text.reply}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      ) : null}
      <Field invalid={failure.field === undefined ? undefined : true}>
        <Textarea
          aria-label={text.message}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          placeholder={note ? text.notePlaceholder : text.replyPlaceholder}
          value={composer.text}
          onValueChange={(next) => {
            composer.setText(next)
          }}
          submitShortcut="mod+enter"
          onSubmit={submit}
          disabled={refusal !== undefined}
          autoResize
          className="max-h-60 bg-background"
        />
        {failure.field === undefined ? null : <FieldError match>{failure.field}</FieldError>}
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-items">
        <p data-slot="resource-thread-error" role="alert" className="min-w-0 flex-1 text-body-sm text-destructive">
          {failure.general ?? refusal ?? ""}
        </p>
        <Button type="submit" size="sm" loading={state.isPending} disabled={refusal !== undefined}>
          {note ? text.addNote : text.sendReply}
        </Button>
      </div>
    </form>
  )
}

function Message({ message, now }: { message: ThreadMessage; now: number }) {
  const { localeCode: locale, timeZone } = useDataLayer()
  const threadLabels = useLabels(threadLabelsOf)
  const note = message.kind === ThreadMessageKind.note
  const author = message.author?.name ?? message.author?.id ?? threadLabels.someone
  return (
    <li
      data-slot="resource-thread-message"
      data-message-id={message.id}
      data-kind={message.kind}
      data-role={message.author?.role}
      className="flex flex-col gap-inline rounded-surface border border-border bg-card px-inset-item py-inset-item data-[kind=note]:border-warning-border data-[kind=note]:bg-warning-soft data-[role=customer]:bg-muted"
    >
      <div className="flex flex-wrap items-baseline gap-inline">
        <span data-slot="resource-thread-author" className="text-body-sm font-medium">
          {author}
        </span>
        <RelativeTime
          value={message.at}
          now={now}
          locale={locale}
          {...(timeZone === undefined ? {} : { timeZone })}
          className="text-caption text-muted-foreground"
        />
        {note ? <Badge tone="warning">{threadLabels.internal}</Badge> : null}
      </div>
      <p data-slot="resource-thread-body" className="text-body break-words whitespace-pre-wrap">
        {message.body}
      </p>
    </li>
  )
}

function useHandle<P, Id, F>(
  thread: Thread<P, Id, F>,
  state: ThreadState<P>,
  composer: ComposerState<P> | undefined,
): ResourceThreadHandle {
  const labels = useLabels(dataLabelsOf)
  const threadLabels = useLabels(threadLabelsOf)
  const refusal = state.decision.kind === DecisionKind.allowed ? undefined : state.decision.reason
  const kindWord = (kind: ThreadMessageKind) =>
    kind === ThreadMessageKind.note ? threadLabels.internal : threadLabels.reply
  return {
    refusal: labels.refusal,
    gate: () => refusal ?? (state.isLoading ? labels.loading : undefined),
    refuseMore: () => (state.hasMore ? (state.isLoadingMore ? labels.loading : undefined) : threadLabels.noMore),
    loadMore: () => {
      state.loadMore()
    },
    refusePost: (kind, text) => (composer ? composer.refuse(kind, text) : threadLabels.notAllowed),
    post: (kind, text) => {
      if (!composer || !isOneOf(thread.kinds, kind)) return Promise.reject(new Error(threadLabels.notAllowed))
      composer.setKind(kind)
      return composer.send(kind, text)
    },
    messages: () =>
      state.messages.map((message) => ({
        value: message.id,
        label: `${message.author?.name ?? message.author?.id ?? threadLabels.someone} (${kindWord(message.kind)}): ${message.body.slice(0, 200)}`,
      })),
  }
}

/**
 * A record's conversation from a `defineThread`: public replies and internal notes, oldest first, with "Show earlier
 * messages" and a composer that switches between Reply and Note, sends with Cmd/Ctrl+Enter and shows the server's
 * field errors. A post that answers the record updates it everywhere. Agents get "reply", "note" and "loadMore".
 */
function ResourceThread<P, Id, F>({
  thread,
  id,
  row,
  size,
  composer = true,
  className,
}: ResourceThreadProps<P, Id, F>) {
  const labels = useLabels(dataLabelsOf)
  const threadLabels = useLabels(threadLabelsOf)
  const text = threadLabels
  const now = useNow()
  const state = useThread(thread, id, { row, ...(size === undefined ? {} : { size }) })
  const composing = useComposer(thread, state)
  const handle = useHandle(thread, state, composer ? composing : undefined)
  const refusal = state.decision.kind === DecisionKind.allowed ? undefined : state.decision.reason
  const name = row === undefined ? text.title : text.of(thread.resource.title(row))
  const shown = thread.kinds.filter((kind) => state.can(kind).kind === DecisionKind.allowed)

  const body = () => {
    if (refusal !== undefined)
      return (
        <Empty size="inline" data-slot="resource-thread-refused">
          <EmptyHeader>
            <EmptyDescription>{refusal}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    if (state.isLoading) return <LoadingState label={labels.loading} size="inline" />
    if (state.error)
      return (
        <Empty size="inline" data-slot="resource-thread-error-state">
          <EmptyHeader>
            <EmptyTitle>{labels.failed}</EmptyTitle>
            <EmptyDescription>{state.error.message}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    if (state.messages.length === 0)
      return (
        <Empty size="inline" data-slot="resource-thread-empty">
          <EmptyHeader>
            <EmptyDescription>{text.empty}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    return (
      <ol data-slot="resource-thread-list" className="m-0 flex list-none flex-col gap-items p-0">
        {state.messages.map((message) => (
          <Message key={message.id} message={message} now={now} />
        ))}
      </ol>
    )
  }

  return (
    <ThreadRoot
      handle={handle}
      aria-label={name}
      aria-busy={state.isLoading || state.isLoadingMore || state.isPending ? "true" : undefined}
      className={cn("flex min-w-0 flex-col gap-group", className)}
    >
      {refusal === undefined && state.hasMore ? (
        <Button
          variant="outline"
          size="sm"
          className="self-center"
          loading={state.isLoadingMore}
          onClick={() => {
            state.loadMore()
          }}
        >
          {text.loadMore}
        </Button>
      ) : null}
      {body()}
      {composer && refusal === undefined && shown.length > 0 ? (
        <Composer composer={composing} kinds={thread.kinds} />
      ) : null}
    </ThreadRoot>
  )
}

/**
 * The composer alone, for a layout that puts it away from the messages. Posts land in a `ResourceThread` of the
 * same `size` on the page. Agents get "reply" and "note".
 */
function ResourceThreadComposer<P, Id, F>({ thread, id, row, size, className }: ThreadProps<P, Id, F>) {
  const threadLabels = useLabels(threadLabelsOf)
  const state = useThread(thread, id, { row, enabled: false, ...(size === undefined ? {} : { size }) })
  const composing = useComposer(thread, state)
  const handle = useHandle(thread, { ...state, hasMore: false }, composing)
  const name = row === undefined ? threadLabels.title : threadLabels.of(thread.resource.title(row))
  return (
    <ThreadRoot handle={handle} aria-label={name} className={cn("min-w-0", className)}>
      <Composer composer={composing} kinds={thread.kinds} />
    </ThreadRoot>
  )
}

export { ResourceThread, ResourceThreadComposer }
export type { ResourceThreadProps, ThreadProps as ResourceThreadComposerProps }
