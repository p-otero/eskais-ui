import type { Token } from "@ui-sdk/react/token-input"
import { AtSignIcon, FileTextIcon, FolderIcon, HashIcon, SlashIcon, UserIcon, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { PromptMentionKind, PromptTokenType, type PromptMention } from "@/components/ui/prompt-composer-model"
import { TokenInputToken, TokenInputTokenRemove } from "@/components/ui/token-input"
import { isOneOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const kindIcons: Record<PromptMentionKind, LucideIcon> = {
  person: UserIcon,
  file: FileTextIcon,
  folder: FolderIcon,
  channel: HashIcon,
}

const kinds = Object.values(PromptMentionKind)

const kindOf = (token: Token) => (isOneOf(kinds, token.data?.kind) ? token.data.kind : undefined)

function initialsOf(name: string) {
  const words = name.split(/\s+/u).filter((word) => word !== "")
  const letters = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return letters.map((word) => Array.from(word)[0]).join("")
}

/** Whether a mention says what it is, with a kind or a picture of its own. */
const pictured = (mention: PromptMention | undefined) => mention?.icon !== undefined || mention?.kind !== undefined

function tilePicture(mention: PromptMention | undefined): ReactNode {
  if (mention?.icon !== undefined) return mention.icon
  if (mention?.kind === PromptMentionKind.person) return initialsOf(mention.label).toLocaleUpperCase()
  const KindIcon = mention?.kind ? kindIcons[mention.kind] : AtSignIcon
  return <KindIcon />
}

/** A mention in the suggestions: a person round, with their initials, and anything else a square tile. */
function PromptMentionTile({ mention }: { mention: PromptMention | undefined }) {
  return (
    <span
      data-slot="prompt-mention-tile"
      data-kind={mention?.kind}
      className={cn(
        "flex size-6 items-center justify-center overflow-hidden bg-muted text-meta text-muted-foreground [&>:not(svg)]:size-full [&>svg]:size-3.5",
        mention?.kind === PromptMentionKind.person ? "rounded-full" : "rounded-md",
      )}
    >
      {tilePicture(mention)}
    </span>
  )
}

/** The picture before a mention's name in its token, at the token's icon size. */
function PromptMentionGlyph({ token, icon }: { token: Token; icon: ReactNode }) {
  const kind = kindOf(token)
  const KindIcon = kind ? kindIcons[kind] : AtSignIcon
  if (icon === undefined) return <KindIcon aria-hidden="true" />
  return (
    <span
      aria-hidden="true"
      data-slot="prompt-mention-glyph"
      className="inline-flex size-3.5 shrink-0 items-center justify-center overflow-hidden rounded-full [&>*]:size-full"
    >
      {icon}
    </span>
  )
}

/** A mention or a command in the message, with `icon` for a mention that has a picture of its own. */
function PromptToken({ token, icon }: { token: Token; icon: ReactNode }) {
  const command = token.type === PromptTokenType.command
  return (
    <TokenInputToken tone={command ? "info" : "neutral"}>
      {command ? <SlashIcon aria-hidden="true" /> : <PromptMentionGlyph token={token} icon={icon} />}
      {command ? token.label.replace(/^\//, "") : token.label}
      <TokenInputTokenRemove />
    </TokenInputToken>
  )
}

export { PromptMentionTile, PromptToken, pictured }
