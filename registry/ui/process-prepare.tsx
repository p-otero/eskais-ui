"use client"

import { PlayIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { CheckboxRow } from "@/components/ui/checkbox-row"
import { Field, FieldLabel } from "@/components/ui/field"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { PageStepInput } from "@/components/ui/page-step-input"
import { RecorderLamp } from "@/components/ui/process-recorder-lamp"
import { useProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { useProcessRows } from "@/components/ui/use-process-recorder"
import { isBlank, variablesOf, type Reading, type StepVariable } from "@/lib/page-step"
import { midSentence } from "@/lib/page-step-text"
import { plainSentence } from "@/lib/page-step-words"
import type { ProcessSession } from "@/lib/process-session"
import { irreversibleIn, lapsOf, recordedRow, type ProcessAnswers, type RecordedProcess } from "@/lib/recorded-process"

type VariableValueProps = {
  variable: StepVariable
  value: Reading | undefined
  /** The row it is for, to tell its field from the other rows'. */
  row?: string
  onValueChange: (value: Reading) => void
}

function VariableValue({ variable, value, row, onValueChange }: VariableValueProps) {
  const labels = useProcessRecorderLabels()
  const { name, component, options, secret, example } = variable
  return (
    <PageStepInput
      label={row === undefined ? name : labels.valueFor(name, row)}
      value={value}
      component={typeof example?.value === "number" ? "number-input" : component}
      options={options}
      secret={secret}
      onValueChange={onValueChange}
    />
  )
}

function VariableField(props: VariableValueProps) {
  return (
    <Field>
      <FieldLabel>{props.variable.name}</FieldLabel>
      <VariableValue {...props} />
    </Field>
  )
}

function useAnswers(variables: readonly StepVariable[], isPerRow: boolean) {
  const [answers, setAnswers] = useState<Record<string, ProcessAnswers>>({})
  const answerOf = (row: string, { name, options, example }: StepVariable) =>
    answers[row]?.[name] ?? (isPerRow && !options ? undefined : example)
  return {
    answerOf,
    answersFor: (row: string): ProcessAnswers =>
      Object.fromEntries(variables.map((variable) => [variable.name, answerOf(row, variable)])),
    answer: (row: string, { name }: StepVariable, value: Reading) => {
      setAnswers((before) => ({ ...before, [row]: { ...before[row], [name]: value } }))
    },
  }
}

type RowsProps = {
  rows: ReturnType<typeof useProcessRows>
  variables: readonly StepVariable[]
  answers: ReturnType<typeof useAnswers>
}

function PreparedRow({ row, rows, variables, answers }: RowsProps & { row: string }) {
  const isPicked = rows.chosen.includes(row)
  const only = variables.length === 1 ? variables[0] : undefined
  const propsOf = (variable: StepVariable) => ({
    row,
    variable,
    value: answers.answerOf(row, variable),
    onValueChange: (value: Reading) => {
      answers.answer(row, variable, value)
    },
  })
  return (
    <li className="flex min-h-control flex-col justify-center gap-inline">
      <div className="flex items-center gap-items">
        <div className="min-w-0 flex-1">
          <CheckboxRow
            label={row}
            checked={isPicked}
            onCheckedChange={(checked) => {
              rows.choose([row], checked === true)
            }}
          />
        </div>
        {isPicked && only ? (
          <div className="w-32 shrink-0">
            <VariableValue {...propsOf(only)} />
          </div>
        ) : null}
      </div>
      {isPicked && variables.length > 1 ? (
        <div className="flex flex-col gap-items ps-group">
          {variables.map((variable) => (
            <VariableField key={variable.name} {...propsOf(variable)} />
          ))}
        </div>
      ) : null}
    </li>
  )
}

function PreparedRows(props: RowsProps) {
  const labels = useProcessRecorderLabels()
  const { names, chosen, choose } = props.rows
  if (names.length === 0) return <p className="text-body-sm text-muted-foreground">{labels.noRows}</p>
  return (
    <ul className="flex flex-col gap-items">
      {names.length > 1 ? (
        <li className="flex min-h-control items-center border-b">
          <CheckboxRow
            label={labels.allRows}
            checked={chosen.length === names.length ? true : chosen.length === 0 ? false : "indeterminate"}
            onCheckedChange={(checked) => {
              choose(names, checked === true)
            }}
          />
        </li>
      ) : null}
      {names.map((row) => (
        <PreparedRow key={row} row={row} {...props} />
      ))}
    </ul>
  )
}

function IrreversibleNote({ process }: { process: RecordedProcess }) {
  const labels = useProcessRecorderLabels()
  const steps = irreversibleIn(process)
  if (steps.length === 0) return null
  const words = [
    ...new Set(steps.map((step) => plainSentence({ ...step, target: { ...step.target, row: "" } }, labels))),
  ]
  return (
    <div className="flex flex-col gap-inline border-t pt-group text-caption text-muted-foreground">
      <p>{labels.irreversible}</p>
      <ul className="flex flex-col gap-inline font-medium text-foreground">
        {words.map((each) => (
          <li key={each}>{each}</li>
        ))}
      </ul>
    </div>
  )
}

type ProcessPrepareProps = { process: RecordedProcess; session: ProcessSession }

/** Asks for what a process needs this time, and nothing else: the rows it runs on and the values left blank. */
function ProcessPrepare({ process, session }: ProcessPrepareProps) {
  const labels = useProcessRecorderLabels()
  const recorded = recordedRow(process)
  const isPerRow = recorded !== undefined
  const variables = variablesOf(process.steps)
  const rows = useProcessRows(recorded)
  const answers = useAnswers(variables, isPerRow)
  const targets = isPerRow ? rows.chosen : [""]
  const isComplete = targets.every((row) =>
    variables.every((variable) => !isBlank(answers.answerOf(row, variable)?.value)),
  )
  const only = variables.length === 1 ? variables[0] : undefined
  return (
    <PageAssistantPanel
      label={labels.prepare}
      mark={<RecorderLamp />}
      title={process.name}
      description={isPerRow ? labels.pickRows(only && midSentence(only.name)) : labels.onlyThis}
      footer={
        <>
          <Button
            disabled={targets.length === 0 || !isComplete}
            onClick={() => {
              void session.start(process, lapsOf(process, rows.chosen, answers.answersFor))
            }}
          >
            <PlayIcon />
            {isPerRow ? labels.startOn(rows.chosen.length) : labels.start}
          </Button>
          <Button variant="ghost" onClick={session.toList}>
            {labels.back}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-group">
        {isPerRow ? (
          <PreparedRows rows={rows} variables={variables} answers={answers} />
        ) : (
          variables.map((variable) => (
            <VariableField
              key={variable.name}
              variable={variable}
              value={answers.answerOf("", variable)}
              onValueChange={(value) => {
                answers.answer("", variable, value)
              }}
            />
          ))
        )}
        <IrreversibleNote process={process} />
      </div>
    </PageAssistantPanel>
  )
}

export { ProcessPrepare }
