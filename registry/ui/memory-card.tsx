"use client"

import { announce, isComposing } from "@ui-sdk/core"
import { Field as FieldPrimitive, FieldLabel as FieldLabelPrimitive } from "@ui-sdk/react/field"
import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react"
import { CheckCheckIcon, CheckIcon, PauseIcon, PencilIcon, PlayIcon, XIcon } from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Link } from "@/components/ui/link"
import { memoryCard } from "@/components/ui/memory-card-primitive"
import {
  ForgetDialog,
  type MemoryForgetOptions,
  type MemoryForgetOutcome,
  type MemoryForgetText,
} from "@/components/ui/memory-forget"
import { Textarea } from "@/components/ui/textarea"
import { VisibleText } from "@/components/ui/visible-text"
import { isRecord } from "@/lib/narrow"
import { rejectionContent, type RejectionFallback } from "@/lib/rejection-content"
import { cn } from "@/lib/utils"

/** `proposed`: offered for the general memory, to accept or reject; `unreviewed` and `reviewed`: in it. */
type MemoryStatus = "proposed" | "unreviewed" | "reviewed"

type Memory = {
  id: string
  text: string
  status: MemoryStatus
  /** A separate axis: a paused memory is kept and not used, whatever its status. */
  paused: boolean
  source?:
    | { label: string; href?: string; onSelect?: undefined }
    | { label: string; onSelect: () => void; href?: undefined }
  /** What it came from, as plain text. */
  quote?: string
}

type MemoryCardBaseText = {
  /** Each status's badge. */
  status: Record<MemoryStatus, string>
  /** The badge of a paused memory. */
  paused: string
  /** Shown when an action fails with something other than a string or a node. */
  error: RejectionFallback
}

type Offered<Name extends string, Callback, Text> =
  | ({ [Key in Name]: Callback } & { text: Text })
  | { [Key in Name]?: undefined }

type MemoryCardProps = {
  memory: Memory
  text: MemoryCardBaseText
  /** Names an action for screen readers and agents: "Accept: Prefers metric units". English by default. */
  actionLabel?: (action: string, memory: Memory) => string
  className?: string
} & Offered<
  "onEdit",
  (id: string, text: string) => unknown,
  { edit: string; editField: string; save: string; cancel: string; editAgentConfirm: string }
> &
  Offered<"onAccept", (id: string) => unknown, { accept: string; acceptAgentConfirm: string }> &
  Offered<"onReject", (id: string) => unknown, { reject: string; rejected: string }> &
  Offered<"onMarkReviewed", (id: string) => unknown, { markReviewed: string; markReviewedAgentConfirm: string }> &
  Offered<"onPause", (id: string) => unknown, { pause: string }> &
  Offered<"onResume", (id: string) => unknown, { resume: string; resumeAgentConfirm: string }> &
  Offered<
    "onForget",
    (id: string, options: MemoryForgetOptions) => MemoryForgetOutcome | void | Promise<MemoryForgetOutcome | void>,
    MemoryForgetText & { forgotten: string }
  >

type Busy = "edit" | "accept" | "reject" | "markReviewed" | "pause" | "resume" | null

const statusTone = { proposed: "info", unreviewed: "warning", reviewed: "success" } as const

const LABEL_TEXT = 60
const defaultActionLabel = (action: string, memory: Memory) =>
  `${action}: ${memory.text.length > LABEL_TEXT ? `${memory.text.slice(0, LABEL_TEXT)}…` : memory.text}`

const settle = (run: () => unknown) =>
  new Promise<unknown>((resolve) => {
    resolve(run())
  })

const cardAttributes = (memory: Memory): Record<`data-${string}`, string> => ({
  "data-slot": "memory-card",
  "data-status": memory.status,
  ...(memory.paused ? { "data-paused": "" } : {}),
})

function focusOnArrival(node: HTMLElement | null) {
  node?.focus()
}

function focusCardWhenLeaving(node: HTMLElement | null) {
  if (!node) return undefined
  return () => {
    if (node.contains(node.ownerDocument.activeElement)) node.closest<HTMLElement>("[data-slot=memory-card]")?.focus()
  }
}

function focusNextCardWhenLeaving(node: HTMLElement | null) {
  if (!node) return undefined
  return () => {
    const doc = node.ownerDocument
    if (!node.contains(doc.activeElement)) return
    const cards = [...doc.querySelectorAll<HTMLElement>("[data-slot=memory-card]")]
    const index = cards.indexOf(node)
    const neighbour =
      cards.slice(index + 1).find((card) => card.isConnected) ??
      cards.slice(0, index).findLast((card) => card.isConnected)
    const target = neighbour ?? node.parentElement?.closest<HTMLElement>("ul, ol, section, [role=region], main")
    if (!target) return undefined
    if (!neighbour && !target.hasAttribute("tabindex")) target.tabIndex = -1
    target.focus()
  }
}

function MemorySource({ source }: { source: NonNullable<Memory["source"]> }) {
  const label = <VisibleText text={source.label} />
  if (source.href !== undefined) {
    return (
      <Link href={source.href} variant="standalone" className="text-caption">
        {label}
      </Link>
    )
  }
  if (source.onSelect) {
    return (
      <Button variant="link" size="sm" className="h-auto px-0" onClick={source.onSelect}>
        {label}
      </Button>
    )
  }
  return label
}

/**
 * One memory an agent keeps about a person: its text, whether it's reviewed (or only proposed) and, apart from that,
 * whether it's paused, with where it came from. Each action shows only when its callback is given. Agents read it;
 * accepting, editing, marking reviewed, resuming and forgetting wait for a person.
 */
function MemoryCard(props: MemoryCardProps) {
  const { memory, actionLabel = defaultActionLabel, className } = props
  const text: MemoryCardBaseText = props.text
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(memory.text)
  const [busy, setBusy] = useState<Busy>(null)
  const [failure, setFailure] = useState<{ error: unknown } | null>(null)
  const returnToEdit = useRef(false)
  const textId = useId()
  const handle = usePrimitive(memoryCard, {
    description: [
      { value: "text", label: memory.text },
      { value: "status", label: text.status[memory.status] },
      ...(memory.paused ? [{ value: "paused", label: text.paused }] : []),
      ...(memory.source ? [{ value: "source", label: memory.source.label }] : []),
      ...(memory.quote === undefined ? [] : [{ value: "quote", label: memory.quote }]),
    ],
  })
  const name = (action: string) => actionLabel(action, memory)

  const run = (action: Exclude<Busy, null>, work: () => unknown, done?: () => void) => {
    if (busy !== null) return undefined
    setBusy(action)
    setFailure(null)
    return settle(work).then(
      () => {
        setBusy(null)
        done?.()
      },
      (error: unknown) => {
        setBusy(null)
        setFailure({ error })
      },
    )
  }

  const startEditing = () => {
    setDraft(memory.text)
    setEditing(true)
  }
  const stopEditing = () => {
    returnToEdit.current = true
    setEditing(false)
  }
  const save = () => {
    const onEdit = props.onEdit
    if (!onEdit) return undefined
    return run("edit", () => onEdit(memory.id, draft), stopEditing)
  }
  const editKeys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      stopEditing()
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !isComposing(event)) {
      event.preventDefault()
      void save()
    }
  }

  const proposed = memory.status === "proposed"
  const off = busy !== null
  const controls: ReactElement[] = []
  if (proposed && props.onAccept) {
    const { onAccept } = props
    controls.push(
      <Button
        key="accept"
        size="sm"
        aria-label={name(props.text.accept)}
        data-agent-confirm={props.text.acceptAgentConfirm}
        disabled={off}
        focusableWhenDisabled
        loading={busy === "accept"}
        onClick={() => run("accept", () => onAccept(memory.id))}
      >
        <CheckIcon />
        {props.text.accept}
      </Button>,
    )
  }
  if (proposed && props.onReject) {
    const { onReject, text: rejectText } = props
    controls.push(
      <Button
        key="reject"
        size="sm"
        variant="outline"
        aria-label={name(rejectText.reject)}
        disabled={off}
        focusableWhenDisabled
        loading={busy === "reject"}
        onClick={() =>
          run(
            "reject",
            () => onReject(memory.id),
            () => {
              announce(rejectText.rejected)
            },
          )
        }
      >
        <XIcon />
        {rejectText.reject}
      </Button>,
    )
  }
  if (props.onEdit && !editing) {
    const editText = props.text
    controls.push(
      <Button
        key="edit"
        size="sm"
        variant="ghost"
        aria-label={name(editText.edit)}
        disabled={off}
        focusableWhenDisabled
        ref={(node: HTMLButtonElement | null) => {
          if (node && returnToEdit.current) {
            returnToEdit.current = false
            node.focus()
          }
        }}
        onClick={startEditing}
      >
        <PencilIcon />
        {editText.edit}
      </Button>,
    )
  }
  if (memory.status === "unreviewed" && props.onMarkReviewed) {
    const { onMarkReviewed } = props
    controls.push(
      <Button
        key="reviewed"
        size="sm"
        variant="ghost"
        aria-label={name(props.text.markReviewed)}
        data-agent-confirm={props.text.markReviewedAgentConfirm}
        disabled={off}
        focusableWhenDisabled
        loading={busy === "markReviewed"}
        onClick={() => run("markReviewed", () => onMarkReviewed(memory.id))}
      >
        <CheckCheckIcon />
        {props.text.markReviewed}
      </Button>,
    )
  }
  const pauseLabel = !memory.paused && props.onPause ? props.text.pause : undefined
  const resumeLabel = memory.paused && props.onResume ? props.text.resume : undefined
  if (!proposed && (pauseLabel !== undefined || resumeLabel !== undefined)) {
    const verb = pauseLabel ?? resumeLabel ?? ""
    controls.push(
      <Button
        key="pause"
        size="sm"
        variant="ghost"
        aria-label={name(verb)}
        data-agent-confirm={memory.paused && props.onResume ? props.text.resumeAgentConfirm : undefined}
        disabled={off}
        focusableWhenDisabled
        loading={busy === "pause" || busy === "resume"}
        onClick={() => {
          const { onResume, onPause } = props
          if (memory.paused) return onResume && run("resume", () => onResume(memory.id))
          return onPause && run("pause", () => onPause(memory.id))
        }}
      >
        {memory.paused ? <PlayIcon /> : <PauseIcon />}
        {verb}
      </Button>,
    )
  }
  if (!proposed && props.onForget) {
    const { onForget, text: forgetText } = props
    controls.push(
      <ForgetDialog
        key="forget"
        text={forgetText}
        subject={memory.text}
        disabled={off}
        onForget={(options) =>
          settle(() => onForget(memory.id, options)).then((outcome) => {
            const related = isRecord(outcome) && Array.isArray(outcome.related) ? outcome.related.length : 0
            if (related === 0) announce(forgetText.forgotten)
          })
        }
      />,
    )
  }

  return usePart(
    handle,
    "root",
    {},
    {
      ...cardAttributes(memory),
      ref: focusNextCardWhenLeaving,
      tabIndex: -1,
      "aria-labelledby": textId,
      className: cn(
        "flex min-w-0 flex-col gap-items rounded-surface border bg-card/(--glass-opacity) p-inset-surface text-card-foreground shadow-surface outline-none backdrop-surface focus-visible:ring-2 focus-visible:ring-ring data-paused:border-dashed",
        className,
      ),
      children: (
        <>
          <div className="flex flex-wrap items-center gap-inline">
            <Badge tone={statusTone[memory.status]}>{text.status[memory.status]}</Badge>
            {memory.paused ? (
              <Badge variant="outline">
                <PauseIcon />
                {text.paused}
              </Badge>
            ) : null}
          </div>
          {editing && props.onEdit ? (
            <FieldPrimitive className="flex flex-col gap-inline">
              <FieldLabelPrimitive className="text-body-sm font-medium">{props.text.editField}</FieldLabelPrimitive>
              <Textarea
                ref={focusOnArrival}
                value={draft}
                onValueChange={setDraft}
                onKeyDown={editKeys}
                autoResize
                className="min-h-20"
              />
            </FieldPrimitive>
          ) : (
            <p id={textId} data-slot="memory-card-text" className="text-body whitespace-pre-wrap wrap-anywhere">
              <VisibleText text={memory.text} />
            </p>
          )}
          {memory.quote === undefined && memory.source === undefined ? null : (
            <figure className="flex flex-col gap-inline">
              {memory.quote === undefined ? null : (
                <blockquote className="border-s-2 ps-items text-body-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">
                  <VisibleText text={memory.quote} />
                </blockquote>
              )}
              {memory.source === undefined ? null : (
                <figcaption className="text-caption text-muted-foreground">
                  <MemorySource source={memory.source} />
                </figcaption>
              )}
            </figure>
          )}
          {failure === null ? null : (
            <Alert tone="destructive" live>
              <AlertDescription className="text-foreground">
                {rejectionContent(failure.error, text.error)}
              </AlertDescription>
            </Alert>
          )}
          {editing && props.onEdit ? (
            <div className="flex flex-wrap items-center gap-inline">
              <Button
                size="sm"
                data-agent-confirm={props.text.editAgentConfirm}
                loading={busy === "edit"}
                onClick={() => save()}
              >
                {props.text.save}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy === "edit"} onClick={stopEditing}>
                {props.text.cancel}
              </Button>
            </div>
          ) : controls.length > 0 ? (
            <div data-slot="memory-card-actions" className="flex flex-wrap items-center gap-inline">
              {controls.map((control) => (
                <span key={control.key} ref={focusCardWhenLeaving} className="contents">
                  {control}
                </span>
              ))}
            </div>
          ) : null}
        </>
      ),
    },
    "article",
  )
}

export { MemoryCard }
export type { Memory, MemoryCardBaseText, MemoryCardProps, MemoryStatus }
