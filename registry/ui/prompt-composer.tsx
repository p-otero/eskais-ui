"use client"

import { createFileInputController } from "@ui-sdk/react/file-input"
import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { toText, type TokenInputValue } from "@ui-sdk/react/token-input"
import { ArrowUpIcon, AtSignIcon, MicIcon, PaperclipIcon, SlashIcon, SquareIcon } from "lucide-react"
import { useId, useMemo, useState, type ReactNode, type SyntheticEvent } from "react"

import { Button } from "@/components/ui/button"
import {
  FileInput,
  FileInputDropzone,
  FileInputFiles,
  FileInputTrigger,
  fileInputLabels,
} from "@/components/ui/file-input"
import { PromptComposerMenu } from "@/components/ui/prompt-composer-menu"
import {
  PromptTokenType,
  createPromptBridge,
  hasContent,
  noteRejection,
  promptComposerLabels,
  promptDescriptions,
  promptTriggers,
  settle,
  tokensOf,
  type PromptCommand,
  type PromptComposerLabels,
  type PromptMention,
  type PromptMentionLoader,
  type PromptSubmission,
} from "@/components/ui/prompt-composer-model"
import { PromptComposerStatus, promptComposer } from "@/components/ui/prompt-composer-primitive"
import { Select, type SelectOptions } from "@/components/ui/select"
import {
  TokenInput,
  TokenInputEditor,
  TokenInputToken,
  TokenInputTokenRemove,
  createTokenInputController,
} from "@/components/ui/token-input"
import { cn } from "@/lib/utils"

type PromptComposerProps = {
  /**
   * Sends the message. The composer empties once it returns, or once a returned Promise resolves; return `false` (or
   * resolve to it) to keep it. A rejection keeps it too, and shows `error`.
   */
  onSend: (message: PromptSubmission) => unknown
  status?: PromptComposerStatus
  /** Stops the reply. Only Stop calls it. */
  onStop?: () => unknown
  /** Who `@` lists, or a loader given what's typed after it. */
  mentions?: readonly PromptMention[] | PromptMentionLoader
  /** What `/` lists at the start of the message. */
  commands?: readonly PromptCommand[]
  /** Runs when a command is chosen, with its arguments by name. */
  onCommand?: (command: string, args: Record<string, string>) => void
  /** Takes files: a paperclip button, drops on the composer and pasted files. */
  attachments?: boolean | { accept?: string | readonly string[]; maxFiles?: number; maxSize?: number }
  /** The models to choose from; without them there's no picker. */
  models?: SelectOptions
  model?: string | null
  defaultModel?: string | null
  onModelChange?: (model: string | null) => void
  /** Adds a microphone button that calls it; `insertText` puts what was heard at the caret. No speech service ships. */
  onVoice?: (composer: { insertText: (text: string) => void }) => unknown
  /** A control of your own beside the microphone's place, like a `VoiceInput`. */
  voice?: ReactNode
  defaultValue?: TokenInputValue
  onValueChange?: (value: TokenInputValue) => void
  /** Shown under the composer, and announced, when `onSend` or `onStop` rejects. */
  error?: (error: unknown, action: "send" | "stop") => ReactNode
  placeholder?: string
  disabled?: boolean
  /** `"enter"` sends on Enter (Shift+Enter starts a line); `"mod+enter"` only on Cmd/Ctrl+Enter. */
  submitShortcut?: "enter" | "mod+enter"
  labels?: Partial<PromptComposerLabels>
  className?: string
}

type ComposerFailure = { error: unknown; action: "send" | "stop" }

const surfaceClassName =
  "flex w-full min-w-0 flex-col items-stretch justify-start gap-inline rounded-surface border border-solid border-input bg-field/(--glass-opacity) p-inline text-start text-body text-foreground shadow-control transition-colors duration-micro ease-standard has-[[data-slot=token-input-editor]:focus-visible]:ring-2 has-[[data-slot=token-input-editor]:focus-visible]:ring-ring data-drag-accept:border-primary data-drag-reject:border-destructive-border data-disabled:opacity-50"

const editorFrameClassName =
  "min-h-control border-0 bg-transparent px-inline shadow-none has-[[data-slot=token-input-editor]:focus-visible]:ring-0"

/**
 * A chat prompt: `@` mentions and `/` commands as tokens (UI SDK's TokenInput and TriggerMenu), attachments by
 * button, drop or paste, an optional model picker and microphone, and Send that turns into Stop while a reply is on
 * its way. Agents write, mention, run commands, attach text files, send and stop.
 */
function PromptComposer({
  onSend,
  status = PromptComposerStatus.ready,
  onStop,
  mentions,
  commands,
  onCommand,
  attachments: attachmentOptions,
  models,
  model: modelProp,
  defaultModel = null,
  onModelChange,
  onVoice,
  voice,
  defaultValue,
  onValueChange,
  error: errorText,
  placeholder,
  disabled = false,
  submitShortcut = "enter",
  labels: labelOverrides,
  className,
}: PromptComposerProps) {
  const labels = { ...promptComposerLabels, ...labelOverrides }
  const [tokens] = useState(createTokenInputController)
  const [files] = useState(createFileInputController)
  const [text, setText] = useState(() => (defaultValue ? toText(defaultValue) : ""))
  const [attached, setAttached] = useState<File[]>([])
  const [ownModel, setOwnModel] = useState(defaultModel)
  const [pending, setPending] = useState(false)
  const [stopPending, setStopPending] = useState(false)
  const [failure, setFailure] = useState<ComposerFailure | null>(null)
  const errorId = useId()
  const model = modelProp === undefined ? ownModel : modelProp
  const limits = typeof attachmentOptions === "object" ? attachmentOptions : {}
  const takesFiles = attachmentOptions !== undefined && attachmentOptions !== false
  const busy = status !== PromptComposerStatus.ready
  const stops = busy && onStop !== undefined
  const hasText = text.trim() !== "" || attached.length > 0
  const shown = failure && errorText ? errorText(failure.error, failure.action) : null

  const triggers = useMemo(() => promptTriggers(mentions, commands), [mentions, commands])
  const descriptions = useMemo(() => promptDescriptions(mentions, commands), [mentions, commands])

  const send = async () => {
    const value = tokens.getValue()
    const sent = tokens.getText()
    const attachments = takesFiles ? [...files.getValue()] : []
    if (!hasContent(tokens, takesFiles ? files : undefined) || disabled || pending || busy) return
    setPending(true)
    setFailure(null)
    const message: PromptSubmission = {
      text: tokens.getLabel().trim(),
      value,
      mentions: tokensOf(value, PromptTokenType.mention),
      commands: tokensOf(value, PromptTokenType.command),
      attachments,
      model,
    }
    const outcome = await settle(() => onSend(message)).then(
      (result) => (result === false ? "kept" : "sent"),
      (reason: unknown) => ({ error: reason }),
    )
    setPending(false)
    if (typeof outcome === "object") {
      setFailure({ error: outcome.error, action: "send" })
      return
    }
    if (outcome === "kept") return
    if (tokens.getText() === sent) tokens.clear()
    if (takesFiles) files.clear()
  }

  const stop = () => {
    if (!onStop || stopPending) return
    setStopPending(true)
    setFailure(null)
    settle(onStop).then(
      () => {
        setStopPending(false)
      },
      (reason: unknown) => {
        setStopPending(false)
        setFailure({ error: reason, action: "stop" })
      },
    )
  }

  const bridge = createPromptBridge({
    tokens,
    files: takesFiles ? files : undefined,
    mentions,
    commands,
    onCommand,
    send: () => {
      void send()
    },
    stop,
  })

  const handle = usePrimitive(promptComposer, {
    bridge,
    status,
    disabled,
    canStop: onStop !== undefined,
    canMention: mentions !== undefined,
    canRunCommands: commands !== undefined && commands.length > 0,
    canAttach: takesFiles,
  })
  const { api } = handle

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (stops) api.stop({ event: event.nativeEvent })
    else api.send({ event: event.nativeEvent })
  }

  const editor = (
    <TokenInput
      controller={tokens}
      defaultValue={defaultValue}
      disabled={disabled}
      submitShortcut={submitShortcut}
      onValueChange={(value) => {
        setText(toText(value))
        onValueChange?.(value)
      }}
      onSubmit={(_value, details) => {
        if (!busy) api.send({ event: details.event })
      }}
      renderToken={(token) => (
        <TokenInputToken tone={token.type === PromptTokenType.command ? "info" : "neutral"}>
          {token.type === PromptTokenType.command ? (
            <SlashIcon aria-hidden="true" />
          ) : (
            <AtSignIcon aria-hidden="true" />
          )}
          {token.type === PromptTokenType.command ? token.label.replace(/^\//, "") : token.label}
          <TokenInputTokenRemove />
        </TokenInputToken>
      )}
      className={editorFrameClassName}
    >
      <TokenInputEditor
        aria-label={labels.message}
        aria-describedby={shown === null ? undefined : errorId}
        placeholder={placeholder}
        data-agent-hidden=""
        className="max-h-48 min-h-control"
      />
      {triggers.length > 0 && (
        <PromptComposerMenu
          triggers={triggers}
          descriptions={descriptions}
          onCommand={onCommand}
          empty={labels.noMatches}
        />
      )}
    </TokenInput>
  )

  const toolbar = (
    <div data-slot="prompt-composer-toolbar" className="flex min-w-0 items-center gap-inline">
      {takesFiles && (
        <FileInputTrigger
          variant="ghost"
          aria-label={labels.attach}
          data-agent-hidden=""
          className="size-control-sm px-0 [&_svg]:size-4"
        >
          <PaperclipIcon />
        </FileInputTrigger>
      )}
      {voice}
      {onVoice && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={labels.voice}
          disabled={disabled}
          className="size-control-sm"
          onClick={() => {
            void settle(() =>
              onVoice({
                insertText: (heard) => {
                  tokens.insert(heard)
                },
              }),
            )
          }}
        >
          <MicIcon />
        </Button>
      )}
      <span className="flex-1" />
      {models && (
        <Select
          options={models}
          aria-label={labels.model}
          size="sm"
          value={model}
          disabled={disabled}
          onValueChange={(next: string | null) => {
            onModelChange?.(next)
            if (modelProp === undefined) setOwnModel(next)
          }}
          triggerProps={{ className: "w-auto max-w-48 border-transparent bg-transparent shadow-none" }}
        />
      )}
      <Button
        type="submit"
        size="icon"
        aria-label={stops ? labels.stop : labels.send}
        data-action={stops ? "stop" : "send"}
        data-agent-hidden=""
        loading={pending || stopPending || status === PromptComposerStatus.stopping || (busy && !stops)}
        disabled={disabled || (!stops && !hasText)}
        focusableWhenDisabled
        className="size-control-sm rounded-full"
        onMouseDown={(event) => {
          if (event.currentTarget.ownerDocument.activeElement?.closest("[data-slot=token-input]"))
            event.preventDefault()
        }}
      >
        {stops ? <SquareIcon className="fill-current" /> : <ArrowUpIcon />}
      </Button>
    </div>
  )

  const body = (
    <>
      {takesFiles && attached.length > 0 && (
        <FileInputFiles
          labels={{ list: labels.attachments, remove: labels.removeAttachment }}
          className="px-inline pt-inline"
        />
      )}
      {editor}
      {toolbar}
    </>
  )

  return usePart(
    handle,
    "root",
    {},
    {
      "aria-label": labels.message,
      className: cn("flex w-full min-w-0 flex-col gap-inline", className),
      children: (
        <form data-slot="prompt-composer" data-status={status} onSubmit={submit} className="contents">
          {takesFiles ? (
            <FileInput
              controller={files}
              multiple
              accept={limits.accept}
              maxFiles={limits.maxFiles}
              maxSize={limits.maxSize}
              disabled={disabled}
              onValueChange={(next) => {
                setAttached(next)
              }}
              onReject={([first]) => {
                if (first)
                  noteRejection(
                    files,
                    fileInputLabels.rejected(first, {
                      maxFiles: limits.maxFiles,
                      maxSize: limits.maxSize,
                      locale: undefined,
                    }),
                  )
              }}
              className="contents"
            >
              <FileInputDropzone className={surfaceClassName}>{body}</FileInputDropzone>
            </FileInput>
          ) : (
            <div data-slot="prompt-composer-surface" className={surfaceClassName}>
              {body}
            </div>
          )}
          <p id={errorId} role="alert" className="text-body-sm text-destructive empty:hidden">
            {shown}
          </p>
        </form>
      ),
    },
  )
}

export { PromptComposer, PromptComposerStatus, promptComposerLabels }
export type {
  PromptCommand,
  PromptComposerLabels,
  PromptComposerProps,
  PromptMention,
  PromptMentionLoader,
  PromptSubmission,
}
