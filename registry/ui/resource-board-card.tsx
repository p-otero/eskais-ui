"use client"

import { memo, type ReactNode } from "react"

import { BoardItem } from "@/components/ui/board"
import type { questionPreload } from "@/components/ui/resource-board-move"

type ResourceBoardCardProps = {
  id: string
  row: unknown
  /** What the card shows from its row: `content` is `look(row)`, so a card renders again only when either changes. */
  look: unknown
  preload: ReturnType<typeof questionPreload>
  content: () => ReactNode
}

// Perf: a drop, a save or a live event gives the board new rows; the cards whose row and look stayed the same don't
// render again, so a move renders the card that moved and not the 200 around it.
const ResourceBoardCard = memo(
  function ResourceBoardCard({ id, preload, content }: ResourceBoardCardProps) {
    return (
      <BoardItem value={id} {...preload}>
        {content()}
      </BoardItem>
    )
  },
  (before, after) =>
    before.id === after.id &&
    before.row === after.row &&
    before.look === after.look &&
    before.preload === after.preload,
)

export { ResourceBoardCard }
