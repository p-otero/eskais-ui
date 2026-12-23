"use client"

import { DialogKind, resolveText, type DialogAnswer, type DialogEntry, type Text } from "@eskais/app-sdk"
import { actionLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useDialogHost, useLabels } from "@eskais/app-sdk/react"
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog"
import { lazy, Suspense, useRef, useState, type KeyboardEvent } from "react"

import { buttonVariants } from "@/components/ui/button-variants"
import { DialogBody, backdropClassName, contentClassName } from "@/components/ui/dialog-surface"
import { Input } from "@/components/ui/input"
import { isRecord } from "@/lib/narrow"
import { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

const confirmValue = "confirm"

function dismissedOf(entry: DialogEntry): DialogAnswer {
  if (entry.kind === DialogKind.confirm) return false
  if (entry.kind === DialogKind.prompt) return null
  return undefined
}

// Perf: a reply that opens a form is rare, so the form and its button load only when one does.
const ActionFormDialog = lazy(() =>
  import("@/components/ui/resource-action-form").then((module) => ({ default: module.ActionFormDialog })),
)

type Settle = (id: number, answer: DialogAnswer) => void
type TextEntry = Exclude<DialogEntry, { kind: typeof DialogKind.action }>
type ActionEntry = Extract<DialogEntry, { kind: typeof DialogKind.action }>

// Spec: a `success` or `error` that runs an action taking input opens its form, through its own checks and confirm.
function QueuedAction({ entry, settle }: { entry: ActionEntry; settle: Settle }) {
  const [open, setOpen] = useState(true)
  const { action, on, input } = entry.request
  return (
    <Suspense fallback={null}>
      <ActionFormDialog
        action={action}
        {...(on === undefined ? {} : { on })}
        {...(isRecord(input) ? { defaults: input } : {})}
        open={open}
        onOpenChange={(next) => {
          if (next) return
          setOpen(false)
          settle(entry.id, undefined)
        }}
      />
    </Suspense>
  )
}

function QueuedDialog({ entry, settle }: { entry: TextEntry; settle: Settle }) {
  const { locale } = useDataLayer()
  const labels = useLabels(actionLabelsOf)
  const text = (value: Text | undefined) => resolveText(value, locale)
  const [open, setOpen] = useState(true)
  const [value, setValue] = useState(entry.kind === DialogKind.prompt ? (entry.request.defaultValue ?? "") : "")
  const answer = useRef<DialogAnswer>(dismissedOf(entry))
  const input = useRef<HTMLInputElement>(null)
  const { request } = entry
  const title = text(request.title)
  const description = text(request.description)
  const destructive = entry.kind === DialogKind.confirm && entry.request.tone === Tone.destructive
  const prompt = entry.kind === DialogKind.prompt ? entry.request : undefined
  const cancelable = entry.kind !== DialogKind.alert
  const cancel = entry.kind === DialogKind.alert ? undefined : text(entry.request.cancelLabel)
  const asked = entry.kind === DialogKind.confirm ? text(entry.request.agentConfirm) : undefined
  const agentConfirm = destructive ? (asked ?? description ?? title) : asked
  const blank = prompt?.required === true && value.trim() === ""
  const accepted = (): DialogAnswer => (entry.kind === DialogKind.confirm ? true : prompt ? value : undefined)
  const close = (given: DialogAnswer) => {
    answer.current = given
    setOpen(false)
  }
  const submitOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || blank) return
    event.preventDefault()
    close(value)
  }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return
        answer.current = details.returnValue === confirmValue ? accepted() : dismissedOf(entry)
        setOpen(false)
      }}
      onOpenChangeComplete={(next) => {
        if (!next) settle(entry.id, answer.current)
      }}
    >
      <AlertDialogBackdrop className={backdropClassName} />
      <AlertDialogContent
        render={(part) => (
          <div
            {...part}
            data-slot="nav-dialog"
            data-kind={entry.kind}
            data-agent-hidden={entry.kind === DialogKind.confirm && entry.request.agentHidden === true ? "" : undefined}
          />
        )}
        className={cn(contentClassName, "max-w-md")}
        {...(prompt ? { initialFocus: () => input.current } : {})}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-inline">
          <AlertDialogTitle className="shrink-0 text-title leading-none">{title}</AlertDialogTitle>
          {description === undefined ? null : (
            <DialogBody>
              <AlertDialogDescription className="text-sm text-muted-foreground">{description}</AlertDialogDescription>
            </DialogBody>
          )}
          {prompt ? (
            <div data-slot="nav-dialog-field" className="flex flex-col gap-items pt-items">
              <Input
                ref={input}
                aria-label={text(prompt.label) ?? title}
                placeholder={text(prompt.placeholder)}
                required={prompt.required === true}
                value={value}
                onValueChange={(next) => {
                  setValue(next)
                }}
                onKeyDown={submitOnEnter}
              />
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col-reverse gap-items sm:flex-row sm:justify-end">
          {cancelable ? (
            <AlertDialogClose className={buttonVariants({ variant: "outline" })}>
              {cancel ?? labels.cancel}
            </AlertDialogClose>
          ) : null}
          <AlertDialogClose
            value={confirmValue}
            disabled={blank}
            data-tone={destructive ? "destructive" : "default"}
            data-agent-confirm={agentConfirm}
            className={buttonVariants({ variant: destructive ? "destructive" : "default" })}
          >
            {text(request.confirmLabel) ?? (entry.kind === DialogKind.alert ? labels.ok : labels.confirm)}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Draws `useDialogs`' confirms, alerts, prompts and action forms in the `DataLayer`'s language, one at a time. Render
 * it once under the `DataLayer` (`NavShell` does). A destructive confirm's button, and any that gives `agentConfirm`,
 * carries `data-agent-confirm`, so an agent shows a person before pressing it.
 */
function NavDialogs() {
  const { current, settle } = useDialogHost()
  if (!current) return null
  if (current.kind === DialogKind.action) return <QueuedAction key={current.id} entry={current} settle={settle} />
  return <QueuedDialog key={current.id} entry={current} settle={settle} />
}

export { NavDialogs }
