import { useState } from "react"
import { ChartColumnIcon, HouseIcon, RocketIcon } from "lucide-react"

import { ActionBarWhileTyping, MobileActionBar } from "@/components/ui/action-bar"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { DurationInput } from "@/components/ui/duration-input"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { MobileNav, type MobileNavItem } from "@/components/ui/mobile-nav"
import { NumberInput, NumberInputControl, NumberInputGroup, NumberInputUnit } from "@/components/ui/number-input"
import {
  SetTable,
  SetTableChangeReason,
  type SetTableColumn,
  type SetTableSet,
  type SetTableText,
} from "@/components/ui/set-table"
import { Textarea } from "@/components/ui/textarea"
import { TimerBar, type TimerBarText } from "@/components/ui/timer-bar"
import { toast, ToastStack } from "@/components/ui/toast"
import { startTimer, type CountdownTimer } from "@/lib/countdown-timer"

const REST_MS = 90_000

const columns: SetTableColumn[] = [
  { id: "weight", label: "Weight", unit: "kg", min: 0, max: 500, step: 2.5 },
  { id: "reps", label: "Reps", min: 0, max: 100, inputMode: "numeric" },
  { id: "effort", label: "Effort", min: 1, max: 10, step: 0.5, optional: true },
]

const tableText: SetTableText = {
  set: "Set",
  done: "Done",
  row: ({ number, kind }) => (kind === undefined ? `Set ${String(number)}` : `Set ${String(number)}, ${kind}`),
  cell: (row, column) => `${row}, ${column.toLowerCase()}`,
  complete: (row) => `${row}, done`,
  previous: (value) => `Previous: ${value}`,
  repeat: "Repeat last",
  increase: (cell) => `Increase ${cell}`,
  decrease: (cell) => `Decrease ${cell}`,
  add: "Add set",
  remove: (row) => `Remove ${row}`,
  removeConfirm: "Deletes one row and its values",
  removed: (row) => `${row} removed`,
  undo: "Undo",
  added: (row) => `${row} added`,
  restored: (row) => `${row} is back`,
  missing: (row, missing) => `${row} needs ${missing.join(", ")}`,
}

const timerText: TimerBarText = {
  timer: "Rest timer",
  pause: "Pause",
  resume: "Resume",
  skip: "Skip rest",
  increase: (seconds) => `Add ${String(seconds)} seconds`,
  decrease: (seconds) => `Remove ${String(seconds)} seconds`,
  remaining: (seconds) => `${String(seconds)} seconds left`,
  finished: "Rest is over",
}

const emptyValues = { weight: null, reps: null, effort: null }

const firstSets: SetTableSet[] = [
  { id: "1", kind: "warmUp", values: { weight: 40, reps: 10, effort: null }, done: true },
  { id: "2", values: { weight: 62.5, reps: 8, effort: 7.5 }, done: true, previous: { weight: 60, reps: 8, effort: 8 } },
  { id: "3", values: emptyValues, done: false, previous: { weight: 60, reps: 8, effort: 8.5 } },
  { id: "4", values: emptyValues, done: false, previous: { weight: 60, reps: 7, effort: 9 } },
]

const routes: readonly MobileNavItem[] = [
  { label: "Home", href: "#home", icon: <HouseIcon /> },
  { label: "Session", href: "#session", icon: <RocketIcon />, current: true },
  { label: "Progress", href: "#progress", icon: <ChartColumnIcon /> },
]

function nextId(sets: readonly SetTableSet[]) {
  return String(Math.max(0, ...sets.map((set) => Number(set.id))) + 1)
}

function firstTimer(params: URLSearchParams): CountdownTimer | null {
  if (params.has("idle")) return null
  return params.has("paused") ? { status: "paused", remainingMs: 75_000 } : startTimer(REST_MS)
}

function NoteDialog() {
  return (
    <Dialog>
      <DialogTrigger>Add note</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Note</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <Field>
            <FieldLabel>Note text</FieldLabel>
            <Textarea />
          </Field>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

function Cardio() {
  return (
    <section aria-labelledby="cardio" className="flex flex-col gap-group">
      <h2 id="cardio" className="text-title tracking-tight">
        Row
      </h2>
      <Field>
        <FieldLabel>Time</FieldLabel>
        <DurationInput
          name="time"
          defaultValue={750}
          min={60}
          max={10_800}
          text={{
            invalid: "Use a time like 12:30.",
            tooShort: (min) => `At least ${min}.`,
            tooLong: (max) => `At most ${max}.`,
          }}
        />
        <FieldDescription>Digits fill from the right: 1230 is 12:30.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Distance</FieldLabel>
        <NumberInput defaultValue={2.5} min={0} step={0.1} name="distance">
          <NumberInputGroup>
            <NumberInputControl inputMode="decimal" />
            <NumberInputUnit>km</NumberInputUnit>
          </NumberInputGroup>
        </NumberInput>
      </Field>
      <Field>
        <FieldLabel>Session notes</FieldLabel>
        <Textarea name="notes" />
      </Field>
    </section>
  )
}

function LiveTrainingDemo() {
  const params = new URLSearchParams(location.search)
  const [sets, setSets] = useState(firstSets)
  const [timer, setTimer] = useState(() => firstTimer(params))
  const [log, setLog] = useState<string[]>([])
  const record = (entry: string) => setLog((entries) => [...entries, entry])

  return (
    <>
      <main
        className={`flex min-h-dvh flex-col gap-section p-group pb-0 ${params.has("nav") ? "mb-(--mobile-nav-offset)" : ""}`}
      >
        <header className="flex items-center justify-between gap-items">
          <h1 className="text-display-sm tracking-tight">Upper body</h1>
          <NoteDialog />
        </header>
        <section aria-labelledby="exercise" className="flex flex-col gap-items">
          <h2 id="exercise" className="text-title tracking-tight">
            Bench press
          </h2>
          <SetTable
            label="Bench press sets"
            sets={sets}
            columns={columns}
            kinds={{ warmUp: "Warm-up" }}
            text={tableText}
            createSet={(previous) => ({
              id: nextId(sets),
              values: emptyValues,
              done: false,
              previous: previous?.done ? previous.values : previous?.previous,
            })}
            onSetsChange={(next, { reason, id }) => {
              record(`${reason}:${id}`)
              setSets(next)
              if (reason === SetTableChangeReason.done && next.find((set) => set.id === id)?.done)
                setTimer(startTimer(REST_MS))
            }}
          />
        </section>
        <Cardio />
        <output data-testid="log" aria-label="Changes" className="sr-only">
          {log.join(" ")}
        </output>
        <div className="mt-auto">
          <MobileActionBar
            label="Session"
            always={params.has("always")}
            whileTyping={
              params.get("typing") === ActionBarWhileTyping.hide
                ? ActionBarWhileTyping.hide
                : ActionBarWhileTyping.above
            }
          >
            <TimerBar
              timer={timer}
              durationMs={REST_MS}
              label="Rest"
              text={timerText}
              onTimerChange={(next, { reason, late }) => {
                record(`timer:${reason}${late ? ":late" : ""}`)
                setTimer(next)
              }}
            />
            <div className="flex gap-items">
              <Button
                variant="outline"
                className="flex-1 pointer-coarse:h-(--control-height-touch)"
                onClick={() => setTimer(startTimer(REST_MS))}
              >
                Start rest
              </Button>
              <Button
                className="flex-1 pointer-coarse:h-(--control-height-touch)"
                onClick={() => toast("Session finished")}
              >
                Finish session
              </Button>
            </div>
          </MobileActionBar>
        </div>
      </main>
      {params.has("nav") ? <MobileNav label="Primary" items={routes} always /> : null}
      <ToastStack />
    </>
  )
}

export { LiveTrainingDemo }
