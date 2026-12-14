"use client"

import {
  ActionTargetKind,
  isRefusal,
  refusalReason,
  type ActionTarget,
  type AnyAction,
  type BoardColumn,
} from "@eskais/app-sdk"
import type { BoardState } from "@eskais/app-sdk/react"
import { ArrowRightLeftIcon } from "lucide-react"
import { lazy, Suspense } from "react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuGroupLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ResourceActionMenuItem } from "@/components/ui/resource-action-menu-item"

const loadQuestion = () => import("@/components/ui/resource-actions")

// Perf: most boards ask nothing, so the forms load when a card that may be asked about is reached.
const ResourceActionButton = lazy(() => loadQuestion().then((module) => ({ default: module.ResourceActionButton })))

const asksFirst = (action: AnyAction) => action.confirm !== undefined || action.options.input !== undefined

const preloadQuestion = () => {
  void loadQuestion()
}
const preloadHandlers = { onPointerEnter: preloadQuestion, onFocus: preloadQuestion }

/** What a card listens to on a board that asks something, so the form is there by the time it's moved. */
const questionPreload = (actions: readonly AnyAction[]) => (actions.some(asksFirst) ? preloadHandlers : undefined)

/** The transition a move has to ask about before it runs, with the card it's for. */
type BoardQuestion = { action: AnyAction; target: ActionTarget<unknown> }

/** What a move to the column asks first, its input or a confirmation; `undefined` for one that runs at once. */
function questionOf<T, F, Id>(state: BoardState<T, F, Id>, row: T, to: string): BoardQuestion | undefined {
  const step = state.stepTo(row, to)
  if (step === undefined || isRefusal(step.allowed) || !asksFirst(step.action)) return undefined
  return { action: step.action, target: { kind: ActionTargetKind.row, row } }
}

/** The dialog of a move that asks first. The card stays where it was until it's done, so closing it changes nothing. */
function BoardQuestionDialog({ question, onClose }: { question: BoardQuestion; onClose: () => void }) {
  return (
    <Suspense fallback={null}>
      <ResourceActionButton
        action={question.action}
        target={question.target}
        hideTrigger
        open
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
      />
    </Suspense>
  )
}

type BoardMoveMenuProps<T, F, Id> = {
  state: BoardState<T, F, Id>
  row: T
  /** The button's name: "Move Write the brief to…". */
  label: string
  /** Over the columns: the field's label. */
  heading: string
  move: (row: T, to: string) => Promise<unknown>
  ask: (question: BoardQuestion) => void
}

function MoveItems<T, F, Id>({ state, row, move, ask }: Omit<BoardMoveMenuProps<T, F, Id>, "label" | "heading">) {
  const from = state.board.columnOf(row)
  const item = (column: BoardColumn) => {
    const question = questionOf(state, row, column.value)
    return (
      <ResourceActionMenuItem
        key={column.value}
        value={column.value}
        reason={refusalReason(state.checkMove(row, column.value))}
        {...(question
          ? {
              onSelect: () => {
                ask(question)
              },
            }
          : { run: () => move(row, column.value) })}
      >
        {column.label}
      </ResourceActionMenuItem>
    )
  }
  return state.columns.filter((column) => column.value !== from).map(item)
}

/** A card's way to the other columns without dragging it: each is off with why where the card can't go. */
function BoardMoveMenu<T, F, Id>({ label, heading, ...items }: BoardMoveMenuProps<T, F, Id>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger variant="ghost" size="icon" aria-label={label}>
        <ArrowRightLeftIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup>
          <DropdownMenuGroupLabel>{heading}</DropdownMenuGroupLabel>
          <MoveItems {...items} />
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { BoardMoveMenu, BoardQuestionDialog, questionOf, questionPreload }
export type { BoardQuestion }
