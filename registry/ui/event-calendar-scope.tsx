"use client"

import { RepeatIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { SeriesAction, type EventCalendarState, type ScopeQuestion } from "@/components/ui/event-calendar-state"
import { Label } from "@/components/ui/label"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { useCalendarState, type CalendarScope } from "@/components/ui/use-event-calendar-state"
import { SeriesScope, seriesScopes } from "@/lib/recurrence-series"

const scopeOf = ({ scope }: EventCalendarState) => scope

function ScopeForm({ handle, model, question }: CalendarScope & { question: ScopeQuestion }) {
  const [chosen, setChosen] = useState<SeriesScope>(SeriesScope.single)
  const { labels, when } = model.text
  const removing = question.action === SeriesAction.remove
  const { title } = question
  const heading = removing ? labels.removeSeries : labels.changeSeries
  return (
    <>
      <DialogHeader>
        <DialogTitle>{heading}</DialogTitle>
        <DialogDescription className="flex items-start gap-inline text-body-sm">
          <RepeatIcon className="h-lh w-3.5 shrink-0" />
          <span className="min-w-0">
            {title} · {when(question.span ?? question.from)}
          </span>
        </DialogDescription>
      </DialogHeader>
      <RadioGroup<SeriesScope>
        aria-label={heading}
        value={chosen}
        onValueChange={(next) => {
          if (next === null) return
          setChosen(next)
          handle.api.showScope(next)
        }}
        className="gap-inline"
      >
        {seriesScopes.map((scope) => (
          <Label
            key={scope}
            className="flex min-h-control items-center gap-items rounded-control px-inset-item text-body has-data-checked:bg-muted pointer-coarse:min-h-(--control-height-touch)"
          >
            <Radio value={scope}>
              <RadioIndicator />
            </Radio>
            {labels.seriesScopes[scope]}
          </Label>
        ))}
      </RadioGroup>
      <DialogFooter>
        <DialogClose variant="ghost">{labels.cancel}</DialogClose>
        <Button
          variant={removing ? "destructive" : "default"}
          data-agent-confirm={removing ? `${heading}: ${title}, ${labels.seriesScopes[chosen]}` : undefined}
          onClick={(press) => {
            handle.api.answerScope(chosen, press.nativeEvent)
          }}
        >
          {removing ? labels.remove : labels.confirm}
        </Button>
      </DialogFooter>
    </>
  )
}

/**
 * Asks which dates of a series a move, a change of length or a removal reaches: this one, it and the ones after it,
 * or all of them. The date shows where it goes while the dialog asks.
 */
function CalendarScopeDialog({ handle, model }: CalendarScope) {
  const question = useCalendarState(handle, scopeOf)
  const [shown, setShown] = useState<ScopeQuestion | null>(question)
  if (question && question !== shown) setShown(question)
  return (
    <Dialog
      open={question !== null}
      onOpenChange={(open) => {
        if (!open) handle.api.answerScope(null)
      }}
    >
      {shown && (
        <DialogContent size="sm" closeButton={false} maximizable={false} data-calendar-scope="">
          <ScopeForm key={`${shown.action}/${shown.id}`} handle={handle} model={model} question={shown} />
        </DialogContent>
      )}
    </Dialog>
  )
}

export { CalendarScopeDialog }
