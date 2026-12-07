"use client"

import { Field as FieldPrimitive, FieldLabel as FieldLabelPrimitive } from "@ui-sdk/react/field"
import { useId, useState, type ReactNode } from "react"
import { ExternalLinkIcon, TrashIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Link } from "@/components/ui/link"
import { Switch } from "@/components/ui/switch"
import { VisibleText } from "@/components/ui/visible-text"
import { cn } from "@/lib/utils"

type MemoryForgetOptions = { deleteConversations: boolean }

/** A memory near the forgotten one that forgetting didn't touch. */
type MemoryRelated = { id: string; label: string; detail?: string }

/** What `onForget` may resolve to: the related memories left as they were, for `MemoryForgetResult`. */
type MemoryForgetOutcome = { related: readonly MemoryRelated[] }

type MemoryForgetText = {
  /** The button that opens the confirmation. */
  forget: string
  /** The confirmation's title. */
  forgetTitle: ReactNode
  forgetDescription?: ReactNode
  /** The button that forgets, which says there is no undo, like "Forget for good". */
  forgetConfirm: ReactNode
  /** The switch's label, like "Also delete the conversations it came from". */
  forgetConversations: ReactNode
  /** A callout in the confirmation, like "The agent's current work is cancelled". */
  forgetWarning?: ReactNode
  /** What a person approves when an agent forgets, from the switch: "Forgets it and deletes 2 conversations". */
  forgetAgentConfirm: (options: MemoryForgetOptions) => string
  /** The confirmation's cancel button; `Cancel` by default. */
  cancel?: ReactNode
}

type ForgetDialogProps = {
  text: MemoryForgetText
  /** Read after the trigger's text, so each memory's trigger has its own name: the memory's text. */
  subject: string
  disabled?: boolean
  onForget: (options: MemoryForgetOptions) => unknown
}

/** Asks before forgetting, with a switch that's off on every opening. No undo follows. */
function ForgetDialog({ text, subject, disabled, onForget }: ForgetDialogProps) {
  const [deleteConversations, setDeleteConversations] = useState(false)
  return (
    <ConfirmDialog
      tone="destructive"
      trigger={
        <>
          <TrashIcon />
          {text.forget}
          <span className="sr-only">: {subject}</span>
        </>
      }
      triggerVariant="ghost"
      triggerDisabled={disabled}
      onOpenChange={(open) => {
        if (open) setDeleteConversations(false)
      }}
      title={text.forgetTitle}
      description={text.forgetDescription}
      calloutTone="warning"
      controls={
        <FieldPrimitive className="flex items-center gap-items pointer-coarse:min-h-(--control-height-touch)">
          <Switch checked={deleteConversations} onCheckedChange={setDeleteConversations} />
          <FieldLabelPrimitive className="cursor-pointer text-body">{text.forgetConversations}</FieldLabelPrimitive>
        </FieldPrimitive>
      }
      confirmLabel={text.forgetConfirm}
      labels={{ cancel: text.cancel }}
      agentConfirm={text.forgetAgentConfirm({ deleteConversations })}
      onConfirm={() => onForget({ deleteConversations })}
    >
      {text.forgetWarning}
    </ConfirmDialog>
  )
}

type MemoryRelatedActions = {
  /** Opens the related memory, by link or callback. */
  open?: { label: string; href: (id: string) => string } | { label: string; onSelect: (id: string) => void }
  /** Leaves it as it is and takes it off the list. */
  keep?: { label: string; onKeep: (id: string) => void }
  /** Forgets it too, after the same confirmation. */
  forget?: { onForget: (id: string, options: MemoryForgetOptions) => unknown; text: MemoryForgetText }
}

type MemoryForgetResultProps = {
  related: readonly MemoryRelated[]
  /** The result's heading, which names it and is read when focus moves to it: "2 related memories were kept". */
  title: ReactNode
  description?: ReactNode
  /** Typed actions per related memory. */
  actions?: MemoryRelatedActions
  /** Your own controls per related memory, instead of `actions`. */
  renderRelatedActions?: (item: MemoryRelated) => ReactNode
  /** An action's name for a related memory: "Keep: Uses metric units". English by default. */
  actionLabel?: (action: string, item: MemoryRelated) => string
  className?: string
}

function focusOnArrival(node: HTMLElement | null) {
  node?.focus({ preventScroll: false })
}

function focusNextWhenLeaving(node: HTMLElement | null) {
  if (!node) return undefined
  return () => {
    if (!node.contains(node.ownerDocument.activeElement)) return
    const list = node.parentElement
    const next = node.nextElementSibling ?? node.previousElementSibling
    const target =
      next?.querySelector<HTMLElement>("a, button") ?? list?.closest<HTMLElement>("[data-slot=memory-forget-result]")
    target?.focus({ preventScroll: true })
  }
}

const defaultActionLabel = (action: string, item: MemoryRelated) => `${action}: ${item.label}`

/**
 * What forgetting a memory left alone: the related memories it didn't touch, each with its own actions. It outlives
 * the forgotten card, so render it where the card was; it takes focus when it appears, which reads its title.
 */
function MemoryForgetResult({
  related,
  title,
  description,
  actions,
  renderRelatedActions,
  actionLabel = defaultActionLabel,
  className,
}: MemoryForgetResultProps) {
  const titleId = useId()
  return (
    <section
      ref={focusOnArrival}
      tabIndex={-1}
      aria-labelledby={titleId}
      data-slot="memory-forget-result"
      className={cn(
        "flex min-w-0 flex-col gap-items rounded-surface border bg-card/(--glass-opacity) p-inset-surface text-card-foreground shadow-surface outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <h3 id={titleId} className="text-title-sm">
        {title}
      </h3>
      {description === undefined ? null : <p className="text-body-sm text-muted-foreground">{description}</p>}
      <ul className="flex flex-col gap-items">
        {related.map((item) => (
          <li
            key={item.id}
            ref={focusNextWhenLeaving}
            data-slot="memory-related"
            className="flex min-w-0 flex-col gap-inline border-t pt-items"
          >
            <p className="text-body whitespace-pre-wrap wrap-anywhere">
              <VisibleText text={item.label} />
            </p>
            {item.detail === undefined ? null : <p className="text-body-sm text-muted-foreground">{item.detail}</p>}
            <div className="flex flex-wrap items-center gap-inline">
              {renderRelatedActions ? (
                renderRelatedActions(item)
              ) : (
                <RelatedActions item={item} actions={actions} label={actionLabel} />
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function RelatedActions({
  item,
  actions,
  label,
}: {
  item: MemoryRelated
  actions?: MemoryRelatedActions
  label: (action: string, item: MemoryRelated) => string
}) {
  if (!actions) return null
  const { open, keep, forget } = actions
  return (
    <>
      {open && "href" in open ? (
        <Link href={open.href(item.id)} variant="standalone" aria-label={label(open.label, item)}>
          <ExternalLinkIcon />
          {open.label}
        </Link>
      ) : null}
      {open && "onSelect" in open ? (
        <Button
          variant="ghost"
          size="sm"
          aria-label={label(open.label, item)}
          onClick={() => {
            open.onSelect(item.id)
          }}
        >
          <ExternalLinkIcon />
          {open.label}
        </Button>
      ) : null}
      {keep ? (
        <Button
          variant="ghost"
          size="sm"
          aria-label={label(keep.label, item)}
          onClick={() => {
            keep.onKeep(item.id)
          }}
        >
          {keep.label}
        </Button>
      ) : null}
      {forget ? (
        <ForgetDialog
          text={forget.text}
          subject={item.label}
          onForget={(options) => forget.onForget(item.id, options)}
        />
      ) : null}
    </>
  )
}

export { ForgetDialog, MemoryForgetResult }
export type {
  MemoryForgetOptions,
  MemoryForgetOutcome,
  MemoryForgetResultProps,
  MemoryForgetText,
  MemoryRelated,
  MemoryRelatedActions,
}
