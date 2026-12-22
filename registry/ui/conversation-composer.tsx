"use client"

import { isComposing } from "@ui-sdk/core"
import { useId, useRef, useState, type SyntheticEvent, type KeyboardEvent, type ReactNode } from "react"
import { ArrowUpIcon, SquareIcon } from "lucide-react"

import { MobileActionBar } from "@/components/ui/action-bar"
import { Button } from "@/components/ui/button"
import { useConversation } from "@/components/ui/conversation"
import { Textarea, createInputController, type InputController } from "@/components/ui/textarea"
import { useComposerDraft } from "@/components/ui/use-composer-draft"
import { cn } from "@/lib/utils"
import { ChatStatus, ComposerAction, SubmitShortcut } from "@/lib/composer"

type ConversationComposerLabels = {
  /** Names the text field. */
  message: string
  /** Names the send button. */
  send: string
  /** Names the button while a reply is on its way, in Send's place. */
  stop: string
  /** Names the bar with `placement="bottom"`. */
  composer: string
}

const conversationComposerLabels: ConversationComposerLabels = {
  message: "Message",
  send: "Send",
  stop: "Stop",
  composer: "Message composer",
}

/** `submitted` and `streaming`: a reply is on its way; `stopping`: the app is stopping it. */
export type ConversationComposerStatus = ChatStatus

type ConversationComposerText = {
  /** Shown under the field, and announced, when `onSend` or `onStop` rejects. */
  error?: (error: unknown, action: ComposerAction) => ReactNode
}

export const ConversationComposerPlacement = { inline: "inline", bottom: "bottom" } as const
export type ConversationComposerPlacement =
  (typeof ConversationComposerPlacement)[keyof typeof ConversationComposerPlacement]

type ConversationComposerProps = {
  /**
   * Sends the trimmed text. The field empties once it returns, or once a returned Promise resolves; return `false`
   * (or resolve to it) to keep the text. A rejection keeps it too, and shows `text.error`. Text typed meanwhile stays.
   */
  onSend: (text: string) => unknown
  /** Where the reply is. Not `ready`, the field still takes text but nothing sends, and Send becomes Stop with `onStop`. */
  status?: ConversationComposerStatus
  /** Stops the reply. Escape doesn't call it: only Stop does. */
  onStop?: () => unknown
  /** The draft, to keep it outside the composer: every change is reported, also when the page hides or it unmounts. */
  value?: string
  onValueChange?: (value: string) => void
  labels?: Partial<ConversationComposerLabels>
  text?: ConversationComposerText
  placeholder?: string
  disabled?: boolean
  /**
   * `"enter"` (default): Enter sends and Shift+Enter starts a line. `"mod+enter"`: only Cmd/Ctrl+Enter sends. `"auto"`:
   * Enter sends from a hardware keyboard and starts a line on a touch keyboard. Cmd/Ctrl+Enter always sends, and
   * Enter never sends while an input method composes.
   */
  submitShortcut?: SubmitShortcut
  /** Reads and writes the field from outside, like a suggestion chip that fills it. */
  controller?: InputController
  /** More controls beside Send, like an attach button. */
  actions?: ReactNode
  /**
   * `"bottom"` pins it to the bottom of a narrow screen, as `MobileActionBar` does: above the software keyboard, the
   * home indicator and a `MobileNav`, keeping its own space.
   */
  placement?: ConversationComposerPlacement
  className?: string
}

type ComposerError = { error: unknown; action: ComposerAction }

const TOUCH_KEYBOARD_SHARE = 0.75

function onTouchKeyboard(view: Window) {
  if (typeof view.matchMedia !== "function" || !view.matchMedia("(pointer: coarse)").matches) return false
  const viewport = view.visualViewport
  if (!viewport) return true
  const { width, height } = view.screen
  const screenHeight = view.innerWidth > view.innerHeight ? Math.min(width, height) : Math.max(width, height)
  return viewport.height * viewport.scale < screenHeight * TOUCH_KEYBOARD_SHARE
}

const settle = (run: () => unknown) =>
  new Promise<unknown>((resolve) => {
    resolve(run())
  })

/** Under a `Conversation`, sending jumps the log to the newest message. */
function ConversationComposer({
  onSend,
  status,
  onStop,
  value,
  onValueChange,
  labels: labelsProp,
  text,
  placeholder,
  disabled,
  submitShortcut = "enter",
  controller,
  actions,
  placement = "inline",
  className,
}: ConversationComposerProps) {
  const labels = { ...conversationComposerLabels, ...labelsProp }
  const [ownController] = useState(createInputController)
  const input = controller ?? ownController
  const field = useRef<HTMLTextAreaElement>(null)
  const reported = useRef(value ?? "")
  const [ownHasText, setHasText] = useState(false)
  const [pending, setPending] = useState(false)
  const [stopPending, setStopPending] = useState(false)
  const [failure, setFailure] = useState<ComposerError | null>(null)
  const errorId = useId()
  const conversation = useConversation()
  const hasText = value === undefined ? ownHasText : value.trim() !== ""
  const busy = status !== undefined && status !== ChatStatus.ready
  const stops = busy && onStop !== undefined
  const shown = failure && text?.error ? text.error(failure.error, failure.action) : null

  const report = (next: string) => {
    reported.current = next
    setHasText(next.trim() !== "")
    onValueChange?.(next)
  }
  useComposerDraft(
    () => field.current?.value,
    () => reported.current,
    report,
  )

  const send = async () => {
    const sent = input.getValue()
    const message = sent.trim()
    if (!message || disabled || pending || busy) return
    conversation?.jumpToLatest()
    setPending(true)
    setFailure(null)
    const outcome = await settle(() => onSend(message)).then(
      (result) => result !== false,
      (error: unknown) => ({ error }),
    )
    setPending(false)
    if (typeof outcome === "object") {
      setFailure({ error: outcome.error, action: ComposerAction.send })
      return
    }
    const element = field.current
    if (!outcome || !element?.isConnected) return
    const now = element.value
    if (now === sent) input.clear()
    else if (now.startsWith(sent)) input.setValue(now.slice(sent.length).trimStart())
  }

  const stop = () => {
    if (!onStop || stopPending || status === ChatStatus.stopping) return
    setStopPending(true)
    setFailure(null)
    settle(onStop).then(
      () => {
        setStopPending(false)
      },
      (error: unknown) => {
        setStopPending(false)
        setFailure({ error, action: ComposerAction.stop })
      },
    )
  }

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    void send()
  }

  const keydown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || isComposing(event)) return
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault()
      void send()
      return
    }
    if (submitShortcut === SubmitShortcut.modEnter || event.shiftKey || event.altKey) return
    if (submitShortcut === SubmitShortcut.auto && onTouchKeyboard(window)) return
    event.preventDefault()
    void send()
  }

  const form = (
    <form
      data-slot="conversation-composer"
      data-status={status}
      onSubmit={submit}
      className={cn(
        "flex flex-col gap-inline",
        placement === ConversationComposerPlacement.inline &&
          "border-t border-border bg-background/(--glass-opacity) px-inset-surface py-group",
        className,
      )}
    >
      <p id={errorId} role="alert" className="text-body-sm text-destructive empty:hidden">
        {shown}
      </p>
      <div className="flex items-end gap-items">
        <Textarea
          ref={field}
          controller={input}
          value={value}
          aria-label={labels.message}
          aria-describedby={shown === null ? undefined : errorId}
          placeholder={placeholder}
          disabled={disabled}
          autoResize
          rows={1}
          onKeyDown={keydown}
          onValueChange={report}
          className="max-h-40 min-h-control resize-none"
        />
        {actions}
        <Button
          type="submit"
          size="icon"
          aria-label={stops ? labels.stop : labels.send}
          data-action={stops ? ComposerAction.stop : ComposerAction.send}
          loading={pending || stopPending || status === ChatStatus.stopping || (busy && !stops)}
          disabled={disabled || (!stops && !hasText)}
          focusableWhenDisabled={status !== undefined}
          className="rounded-full"
          onMouseDown={(event) => {
            if (event.currentTarget.ownerDocument.activeElement === field.current) event.preventDefault()
          }}
          onKeyDown={(event) => {
            if (event.repeat) event.preventDefault()
          }}
          onClick={(event) => {
            if (!stops) return
            event.preventDefault()
            if (event.detail <= 1) stop()
          }}
        >
          {stops ? <SquareIcon className="fill-current" /> : <ArrowUpIcon />}
        </Button>
      </div>
    </form>
  )

  if (placement === ConversationComposerPlacement.inline) return form
  return (
    <MobileActionBar label={labels.composer} always>
      {form}
    </MobileActionBar>
  )
}

export { ConversationComposer, conversationComposerLabels }
export type { ConversationComposerLabels, ConversationComposerProps, ConversationComposerText }
