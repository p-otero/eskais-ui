"use client"

import {
  amountText,
  ConflictChoice,
  conflictFields,
  conflictText,
  FieldKind,
  FormStage,
  isEditConflict,
  mergeConflict,
  type ConflictField,
  type Option,
  type Formatter,
  type ResolvedField,
  type Resource,
} from "@eskais/app-sdk"
import { ConflictChange } from "@eskais/app-sdk"
import { defaultChoices, hiddenNamesOf, isNamedTo, shownValues, type RelatedReader } from "@eskais/app-sdk/blocks"
import { editConflictLabelsOf } from "@eskais/app-sdk"
import { type EditConflict, type EditConflictLabels } from "@eskais/app-sdk"
import { useFormat, useLabels, useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { writeRow } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { resourceConflict, type ResourceConflictHandle } from "@/components/ui/resource-conflict-primitive"
import { permitted } from "@/components/ui/resource-kit"
import { isOneOf, isRecord, stringOf } from "@/lib/narrow"

const { Root: ConflictRoot } = createParts(resourceConflict, { root: "div" })

const choices = Object.values(ConflictChoice)

type ResourceConflictDialogProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id
  /** The conflict a save rejected with; the dialog is open while there is one. */
  conflict: EditConflict<T> | undefined
  /** The fields' labels and choices; the resource's edit fields by default. */
  fields?: readonly ResolvedField<T>[]
  /** The record once it's settled: `saved` with yours or the merge, or the server's when you took theirs. */
  onResolved: (row: T, saved: boolean) => void
  /** Closed without settling it: the edit stays as it was. */
  onDismiss: () => void
}

export const ConflictVersion = { mine: "mine", theirs: "theirs", base: "base" } as const
export type ConflictVersion = (typeof ConflictVersion)[keyof typeof ConflictVersion]

type Labels = ReturnType<typeof useResourceLayer>["labels"]

type Wording = { labels: Labels; text: EditConflictLabels; fmt: Formatter; reader: RelatedReader }

function shown<T>(
  value: unknown,
  field: ResolvedField<T> | undefined,
  record: unknown,
  { labels, fmt, reader }: Pick<Wording, "labels" | "fmt" | "reader">,
): string {
  if (value === undefined || value === null || value === "") return labels.notSet
  const hidden = hiddenNamesOf({ key: "value", named: field?.relation }, { value }, reader)
  if (hidden !== undefined) return hidden.join(", ")
  if (typeof value === "boolean") return value ? labels.yes : labels.no
  const given = field?.options
  const options: readonly Option[] = given === undefined || typeof given === "function" ? [] : given
  if (Array.isArray(value))
    return value.map((entry: unknown) => shown(entry, field, record, { labels, fmt, reader })).join(", ")
  if (isRecord(value)) {
    const children = field?.fields
    const seen = children?.flatMap(({ key }) => (key in value ? [[key, value[key]] as const] : []))
    return JSON.stringify(shownValues(children ?? [], seen === undefined ? value : Object.fromEntries(seen), record))
  }
  if (field && typeof value === "number" && (field.kind === FieldKind.currency || field.minorUnits === true))
    return amountText(fmt, field, value, record)
  const text = stringOf(value)
  return options.find((option) => option.value === text)?.label ?? text
}

function ConflictFieldChoice<T>({
  field,
  resolved,
  choice,
  onChoose,
  disabled,
  records,
  wording,
}: {
  field: ConflictField
  resolved: ResolvedField<T> | undefined
  choice: ConflictChoice
  onChoose: (choice: ConflictChoice) => void
  disabled: boolean
  records: Record<ConflictVersion, unknown>
  wording: Wording
}) {
  const { text } = wording
  const label = resolved?.label ?? field.key
  return (
    <div data-slot="resource-conflict-field" data-changed={field.changed} className="flex flex-col gap-inline">
      <span className="text-body-sm font-medium">{label}</span>
      <RadioGroup<ConflictChoice>
        aria-label={text.choice(label)}
        value={choice}
        disabled={disabled}
        onValueChange={(next) => {
          if (next !== null) onChoose(next)
        }}
        className="gap-inline"
      >
        <Label className="pointer-coarse:min-h-(--control-height-touch)">
          <Radio value={ConflictChoice.mine}>
            <RadioIndicator />
          </Radio>
          <span>
            <span className="text-muted-foreground">{text.yours}: </span>
            {shown(field.mine, resolved, records.mine, wording)}
          </span>
        </Label>
        <Label className="pointer-coarse:min-h-(--control-height-touch)">
          <Radio value={ConflictChoice.theirs}>
            <RadioIndicator />
          </Radio>
          <span>
            <span className="text-muted-foreground">{text.theirs}: </span>
            {shown(field.theirs, resolved, records.theirs, wording)}
          </span>
        </Label>
      </RadioGroup>
      {field.changed === ConflictChange.both ? null : (
        <span className="text-caption text-muted-foreground">
          {text.original}: {shown(field.base, resolved, records.base, wording)}
        </span>
      )}
    </div>
  )
}

/**
 * Settles an edit someone else saved first (`EditConflict`): each field that differs with yours, theirs and the
 * original, and "keep mine" (saves yours over the newer version), "take theirs" (drops yours) or a merge chosen field
 * by field. Agents get "choose", "keepMine", "takeTheirs" and "merge", refused with why while it saves.
 */
function ResourceConflictDialog<T, Id, F>({
  resource: resourceProp,
  id,
  conflict: given,
  fields,
  onResolved,
  onDismiss,
}: ResourceConflictDialogProps<T, Id, F>) {
  const { labels, resource, errors, locale, session } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  const fmt = useFormat()
  const client = useQueryClient()
  const [shownConflict, setShownConflict] = useState<{ from: EditConflict<T> | undefined; now: EditConflict<T> }>()
  const [picked, setPicked] = useState<Record<string, ConflictChoice>>({})
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string>()
  const conflict = shownConflict?.from === given && shownConflict !== undefined ? shownConflict.now : given
  const every = conflict === undefined ? [] : conflictFields(conflict)
  const chosen = { ...defaultChoices(every), ...picked }
  const differing = every.filter((field) => isNamedTo(resource, field.key, session))
  const resolvedFields = permitted(fields ?? resource.formFields(FormStage.edit), session)
  const text = useLabels(editConflictLabelsOf, resourceProp)
  const records = {
    mine: { ...conflict?.current, ...conflict?.mine },
    theirs: conflict?.current,
    base: conflict?.base,
  }

  const save = async (patch: Partial<T>) => {
    if (conflict === undefined) return undefined
    setSaving(true)
    setFailure(undefined)
    const outcome = await mutations
      .update(id, patch, { version: resource.versionOf(conflict.current), base: conflict.current })
      .then(
        (row) => ({ row, error: undefined }),
        (error: unknown) => ({ row: undefined, error }),
      )
    setSaving(false)
    setPicked({})
    if (outcome.row !== undefined) {
      onResolved(outcome.row, true)
      return outcome.row
    }
    if (isEditConflict<T>(outcome.error)) setShownConflict({ from: given, now: outcome.error })
    else setFailure(labels.failed)
    throw outcome.error
  }
  const keepMine = () => save(conflict?.mine ?? {})
  const merge = () => save(conflict === undefined ? {} : mergeConflict(conflict, chosen))
  const takeTheirs = () => {
    if (conflict === undefined) return undefined
    writeRow(client, resource, conflict.current)
    setPicked({})
    onResolved(conflict.current, false)
    return conflict.current
  }
  const handle: ResourceConflictHandle = {
    refusal: labels.refusal,
    gate: () => (conflict === undefined ? text.noConflict : saving ? text.saving : undefined),
    refuse: (field, side) => {
      if (!differing.some((entry) => entry.key === field)) return text.noField(stringOf(field))
      return isOneOf(choices, side) ? undefined : text.noSide(stringOf(side))
    },
    choose: (field, side) => {
      if (isOneOf(choices, side)) setPicked((previous) => ({ ...previous, [field]: side }))
    },
    keepMine,
    takeTheirs,
    merge,
  }
  const title = conflict === undefined ? "" : text.title(resource.title(conflict.current))
  const sentence =
    conflict === undefined ? "" : conflictText(resource, conflict, { errors, locale, labels }, text.description)

  return (
    <Dialog
      open={conflict !== undefined}
      onOpenChange={(open) => {
        if (open || saving) return
        setPicked({})
        onDismiss()
      }}
    >
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{sentence}</DialogDescription>
        </DialogHeader>
        <DialogBody className="gap-group">
          {differing.map((field) => (
            <ConflictFieldChoice
              key={field.key}
              field={field}
              resolved={resolvedFields.find((entry) => entry.key === field.key)}
              choice={chosen[field.key] ?? ConflictChoice.mine}
              onChoose={(side) => {
                setPicked((previous) => ({ ...previous, [field.key]: side }))
              }}
              disabled={saving}
              records={records}
              wording={{ labels, text, fmt, reader: { session, locale } }}
            />
          ))}
          <p role="alert" className="text-body-sm text-destructive empty:hidden">
            {failure}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => takeTheirs()}>
            {text.takeTheirs}
          </Button>
          <Button variant="outline" disabled={saving} onClick={() => void keepMine().catch(() => undefined)}>
            {text.keepMine}
          </Button>
          <Button loading={saving} onClick={() => void merge().catch(() => undefined)}>
            {text.merge}
          </Button>
        </DialogFooter>
        <ConflictRoot handle={handle} aria-label={title} className="sr-only" />
      </DialogContent>
    </Dialog>
  )
}

export { ResourceConflictDialog }
export type { ResourceConflictDialogProps }
