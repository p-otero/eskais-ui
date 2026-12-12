import type { FileInputController } from "@ui-sdk/react/file-input"
import type { Token, TokenInputController, TokenInputValue } from "@ui-sdk/react/token-input"
import type { TriggerArgument, TriggerDefinition, TriggerMenuDataItem } from "@ui-sdk/react/trigger-menu"

import type { PromptComposerBridge } from "@/components/ui/prompt-composer-primitive"

type PromptComposerLabels = {
  /** Names the text field. */
  message: string
  send: string
  /** Names the button while a reply is on its way, in Send's place. */
  stop: string
  attach: string
  /** Names the microphone button `onVoice` adds. */
  voice: string
  model: string
  /** Names the list of attached files. */
  attachments: string
  removeAttachment: (name: string) => string
  /** Shown in the suggestions when nothing matches what's typed after `@` or `/`. */
  noMatches: string
}

const promptComposerLabels: PromptComposerLabels = {
  message: "Message",
  send: "Send",
  stop: "Stop",
  attach: "Attach files",
  voice: "Dictate",
  model: "Model",
  attachments: "Attachments",
  removeAttachment: (name) => `Remove ${name}`,
  noMatches: "No matches",
}

/** Someone or something `@` mentions: a person, a file, a channel. */
type PromptMention = { value: string; label: string; description?: string; keywords?: string[] }

type PromptMentionLoader = (query: string, options: { signal: AbortSignal }) => Promise<readonly PromptMention[]>

/** A command `/` starts the message with, like `/summarize`, with the arguments it asks for in order. */
type PromptCommand = {
  value: string
  label: string
  description?: string
  keywords?: string[]
  arguments?: TriggerArgument[]
  /** Sends the message as soon as it's chosen. */
  submit?: boolean
}

type PromptSubmission = {
  /** The message as people read it, mentions and commands by their labels. */
  text: string
  /** Text and tokens, for an app that resolves mentions by value. */
  value: TokenInputValue
  mentions: Token[]
  commands: Token[]
  attachments: File[]
  model: string | null
}

const PromptTokenType = { mention: "mention", command: "command" } as const

const settle = (run: () => unknown) =>
  new Promise<unknown>((resolve) => {
    resolve(run())
  })

const fold = (text: string) => text.trim().toLocaleLowerCase()

function matchOf<Item extends { value: string; label: string }>(items: readonly Item[], name: string) {
  const wanted = fold(name).replace(/^[@/]/, "")
  return items.find((item) => fold(item.value) === wanted || fold(item.label) === wanted)
}

const commandToken = (command: PromptCommand, args: Record<string, string>): Token => ({
  type: PromptTokenType.command,
  value: command.value,
  label: `/${command.label}`,
  data: { arguments: args },
})

const tokensOf = (value: TokenInputValue, type: string) =>
  value.filter((segment): segment is Token => typeof segment !== "string" && segment.type === type)

const mentionItem = (mention: PromptMention): TriggerMenuDataItem => ({
  value: mention.value,
  label: mention.label,
  keywords: mention.keywords,
})

const mentionLoader = (load: PromptMentionLoader) => async (query: string, options: { signal: AbortSignal }) =>
  (await load(query, options)).map(mentionItem)

/** `@` for mentions and `/` at the start for commands, which become command tokens with their arguments. */
function promptTriggers(
  mentions?: readonly PromptMention[] | PromptMentionLoader,
  commands?: readonly PromptCommand[],
) {
  const list: TriggerDefinition[] = []
  if (mentions) {
    list.push({
      char: "@",
      type: PromptTokenType.mention,
      maxVisible: 8,
      items: typeof mentions === "function" ? mentionLoader(mentions) : mentions.map(mentionItem),
    })
  }
  if (commands && commands.length > 0) {
    list.push({
      char: "/",
      boundary: "start",
      type: PromptTokenType.command,
      items: commands.map((command) => ({
        value: command.value,
        label: command.label,
        keywords: command.keywords,
        arguments: command.arguments,
        after: command.submit ? ("submit" as const) : undefined,
      })),
      insert: (item, details) => {
        const command = commands.find((entry) => entry.value === item.value)
        return command ? commandToken(command, details.arguments) : `/${item.label} `
      },
    })
  }
  return list
}

/** The line under a suggestion, by trigger and value: `@ada`, `/summarize`. */
function promptDescriptions(
  mentions?: readonly PromptMention[] | PromptMentionLoader,
  commands?: readonly PromptCommand[],
) {
  const map = new Map<string, string>()
  if (mentions && typeof mentions !== "function")
    for (const entry of mentions) if (entry.description) map.set(`@${entry.value}`, entry.description)
  for (const entry of commands ?? []) if (entry.description) map.set(`/${entry.value}`, entry.description)
  return map
}

type BridgeParts = {
  tokens: TokenInputController
  /** Only while the composer takes attachments: the controller works once its file input renders. */
  files: FileInputController | undefined
  mentions?: readonly PromptMention[] | PromptMentionLoader
  commands?: readonly PromptCommand[]
  onCommand?: (command: string, args: Record<string, string>) => void
  send: () => void
  stop: () => void
}

const rejections = new WeakMap<FileInputController, string | null>()

/** Keeps why the file input left a file out, for the `attach` that added it to read. */
function noteRejection(files: FileInputController, why: string) {
  rejections.set(files, why)
}

const hasContent = (tokens: TokenInputController, files: FileInputController | undefined) =>
  tokens.getLabel().trim() !== "" || (files?.getValue().length ?? 0) > 0

function insertMention(tokens: TokenInputController, mentions: BridgeParts["mentions"], who: string) {
  if (typeof mentions === "function") {
    const lookup = new AbortController()
    tokens.insert(
      { type: PromptTokenType.mention, value: who, label: who },
      {
        at: "end",
        resolve: mentions(who, { signal: lookup.signal }).then((found) => {
          const match = matchOf(found, who)
          if (!match) throw new RangeError(`No one called "${who}" to mention.`)
          return { value: match.value, label: match.label }
        }),
      },
    )
    return
  }
  const listed = mentions ?? []
  const match = matchOf(listed, who)
  if (!match) {
    const names = listed.map((entry) => entry.label).join(", ")
    throw new RangeError(`No one called "${who}" to mention. Listed: ${names}.`)
  }
  tokens.insert({ type: PromptTokenType.mention, value: match.value, label: match.label }, { at: "end" })
}

/** What the composer's actions do, through its token and file controllers. */
function createPromptBridge({
  tokens,
  files,
  mentions,
  commands,
  onCommand,
  send,
  stop,
}: BridgeParts): PromptComposerBridge {
  return {
    hasText: () => hasContent(tokens, files),
    setText: (next) => {
      tokens.setValue(next === "" ? [] : [next])
    },
    mention: (who) => {
      insertMention(tokens, mentions, who)
    },
    runCommand: (name, args) => {
      const command = matchOf(commands ?? [], name)
      if (!command) {
        const names = (commands ?? []).map((entry) => `/${entry.label}`).join(", ")
        throw new RangeError(`No command "/${name}". Commands: ${names}.`)
      }
      const wanted = command.arguments ?? []
      const missing = wanted.filter((argument, at) => argument.required && !args[at]?.trim())
      if (missing.length > 0)
        throw new RangeError(`/${command.label} needs ${missing.map((argument) => argument.name).join(", ")}.`)
      const named = Object.fromEntries(wanted.flatMap((argument, at) => (args[at] ? [[argument.name, args[at]]] : [])))
      const rest = tokens
        .getValue()
        .filter((segment) => typeof segment === "string" || segment.type !== PromptTokenType.command)
      tokens.setValue([commandToken(command, named), " ", ...rest])
      onCommand?.(command.value, named)
      if (command.submit) send()
    },
    attach: (file) => {
      if (!files) return "this composer takes no attachments"
      rejections.set(files, null)
      files.addFiles([file])
      return rejections.get(files) ?? null
    },
    send,
    stop,
  }
}

export {
  PromptTokenType,
  createPromptBridge,
  hasContent,
  noteRejection,
  promptComposerLabels,
  promptDescriptions,
  promptTriggers,
  settle,
  tokensOf,
}
export type { PromptCommand, PromptComposerLabels, PromptMention, PromptMentionLoader, PromptSubmission }
