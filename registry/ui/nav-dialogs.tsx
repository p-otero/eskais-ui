"use client"

import { DialogKind, resolveText, type DialogAnswer, type DialogEntry, type Text } from "@eskais/app-sdk"
import { useDataLayer, useDialogHost } from "@eskais/app-sdk/react"
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog"
import { useRef, useState, type KeyboardEvent } from "react"

import { buttonVariants } from "@/components/ui/button"
import { DialogBody, backdropClassName, contentClassName } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

const confirmValue = "confirm"

function dismissedOf(entry: DialogEntry): DialogAnswer {
  if (entry.kind === DialogKind.confirm) return false
  if (entry.kind === DialogKind.prompt) return null
  return undefined
}

function QueuedDialog({ entry, settle }: { entry: DialogEntry; settle: (id: number, answer: DialogAnswer) => void }) {
  const { labels, locale } = useDataLayer()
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
  const agentConfirm = destructive ? (text(entry.request.agentConfirm) ?? description ?? title) : undefined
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
        render={(part) => <div {...part} data-slot="nav-dialog" data-kind={entry.kind} />}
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
 * Draws `useDialogs`' confirms, alerts and prompts with alert dialog parts, in the `DataLayer`'s language: one at a
 * time, the rest after it in order. Render it once under the `DataLayer` (`NavShell` does); a second one waits as a
 * spare. A destructive confirm's button carries `data-agent-confirm`, so an agent shows a person before pressing it.
 */
function NavDialogs() {
  const { current, settle } = useDialogHost()
  if (!current) return null
  return <QueuedDialog key={current.id} entry={current} settle={settle} />
}

export { NavDialogs }
