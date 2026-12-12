import type { FileInputController } from "@ui-sdk/react/file-input"
import type { Token, TokenInputController, TokenInputValue } from "@ui-sdk/react/token-input"
import type { TriggerArgument, TriggerDefinition, TriggerMenuDataItem } from "@ui-sdk/react/trigger-menu"
import type { ReactNode } from "react"

import type { PromptComposerBridge } from "@/components/ui/prompt-composer-primitive"

/** What a mention is, which picks its picture in the suggestions and its icon in the message. */
const PromptMentionKind = { person: "person", file: "file", folder: "folder", channel: "channel" } as const
type PromptMentionKind = (typeof PromptMentionKind)[keyof typeof PromptMentionKind]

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
  /** Read after a mention's name in the suggestions: "person". */
  mentionKind: (kind: PromptMentionKind) => string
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
  mentionKind: (kind) => kind,
  noMatches: "No matches",
}

/** Someone or something `@` mentions: a person, a file, a channel. */
type PromptMention = {
  value: string
  label: string
  description?: string
  keywords?: string[]
  kind?: PromptMentionKind
  /** A picture instead of the kind's: an `Avatar`, an `<img>` or an icon. It fills the tile, and the token's icon. */
  icon?: ReactNode
}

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

const mentionToken = (mention: PromptMention): Token => ({
  type: PromptTokenType.mention,
  value: mention.value,
  label: mention.label,
  data: { trigger: "@", kind: mention.kind },
})

type PromptMentionDirectory = {
  remember: (mentions: readonly PromptMention[]) => void
  get: (value: string) => PromptMention | undefined
}

/** What a loader has returned, by value: the suggestions and the tokens read a mention's picture from it. */
function createMentionDirectory(): PromptMentionDirectory {
  const known = new Map<string, PromptMention>()
  return {
    remember: (mentions) => {
      for (const mention of mentions) known.set(mention.value, mention)
    },
    get: (value) => known.get(value),
  }
}

type PromptMentions = readonly PromptMention[] | PromptMentionLoader

function mentionOf(mentions: PromptMentions | undefined, directory: PromptMentionDirectory, value: string) {
  const listed = typeof mentions === "function" ? undefined : mentions?.find((mention) => mention.value === value)
  return listed ?? directory.get(value)
}

const remembering =
  (load: PromptMentionLoader, directory: PromptMentionDirectory): PromptMentionLoader =>
  async (query, options) => {
    const found = await load(query, options)
    directory.remember(found)
    return found
  }

const mentionLoader =
  (load: PromptMentionLoader, directory: PromptMentionDirectory) =>
  async (query: string, options: { signal: AbortSignal }) =>
    (await remembering(load, directory)(query, options)).map(mentionItem)

/** `@` for mentions and `/` at the start for commands, which become command tokens with their arguments. */
function promptTriggers(
  mentions: PromptMentions | undefined,
  commands: readonly PromptCommand[] | undefined,
  directory: PromptMentionDirectory,
) {
  const list: TriggerDefinition[] = []
  if (mentions) {
    list.push({
      char: "@",
      type: PromptTokenType.mention,
      maxVisible: 8,
      items: typeof mentions === "function" ? mentionLoader(mentions, directory) : mentions.map(mentionItem),
      insert: (item) =>
        mentionToken(
          mentionOf(mentions, directory, String(item.value)) ?? { value: String(item.value), label: item.label },
        ),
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

type BridgeParts = {
  tokens: TokenInputController
  /** Only while the composer takes attachments: the controller works once its file input renders. */
  files: FileInputController | undefined
  mentions?: PromptMentions
  directory: PromptMentionDirectory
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

function insertMention({ tokens, mentions, directory }: BridgeParts, who: string) {
  if (typeof mentions === "function") {
    const lookup = new AbortController()
    tokens.insert(
      { type: PromptTokenType.mention, value: who, label: who },
      {
        at: "end",
        resolve: remembering(mentions, directory)(who, { signal: lookup.signal }).then((found) => {
          const match = matchOf(found, who)
          if (!match) throw new RangeError(`No one called "${who}" to mention.`)
          const { value, label, data } = mentionToken(match)
          return { value, label, data }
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
  tokens.insert(mentionToken(match), { at: "end" })
}

/** What the composer's actions do, through its token and file controllers. */
function createPromptBridge(parts: BridgeParts): PromptComposerBridge {
  const { tokens, files, commands, onCommand, send, stop } = parts
  return {
    hasText: () => hasContent(tokens, files),
    setText: (next) => {
      tokens.setValue(next === "" ? [] : [next])
    },
    mention: (who) => {
      insertMention(parts, who)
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
  PromptMentionKind,
  PromptTokenType,
  createMentionDirectory,
  createPromptBridge,
  hasContent,
  mentionOf,
  noteRejection,
  promptComposerLabels,
  promptTriggers,
  settle,
  tokensOf,
}
export type {
  PromptCommand,
  PromptComposerLabels,
  PromptMention,
  PromptMentionDirectory,
  PromptMentionLoader,
  PromptMentions,
  PromptSubmission,
}
