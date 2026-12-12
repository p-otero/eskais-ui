"use client"

import {
  ConflictChange,
  ConflictChoice,
  conflictFields,
  defaultChoices,
  FormStage,
  isEditConflict,
  mergeConflict,
  type ConflictField,
  type Option,
  type EditConflict,
  type ResolvedField,
  type Resource,
} from "@eskais/app-sdk"
import { useResourceLayer, useResourceMutations, writeRow } from "@eskais/app-sdk/react"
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

type Labels = ReturnType<typeof useResourceLayer>["labels"]

function shown<T>(value: unknown, field: ResolvedField<T> | undefined, labels: Labels): string {
  if (value === undefined || value === null || value === "") return labels.notSet
  if (typeof value === "boolean") return value ? labels.yes : labels.no
  const given = field?.options
  const options: readonly Option[] = given === undefined || typeof given === "function" ? [] : given
  if (Array.isArray(value)) return value.map((entry: unknown) => shown(entry, field, labels)).join(", ")
  if (isRecord(value)) return JSON.stringify(value)
  const text = stringOf(value)
  return options.find((option) => option.value === text)?.label ?? text
}

function ConflictFieldChoice<T>({
  field,
  resolved,
  choice,
  onChoose,
  disabled,
  labels,
}: {
  field: ConflictField
  resolved: ResolvedField<T> | undefined
  choice: ConflictChoice
  onChoose: (choice: ConflictChoice) => void
  disabled: boolean
  labels: Labels
}) {
  const text = labels.editConflict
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
            {shown(field.mine, resolved, labels)}
          </span>
        </Label>
        <Label className="pointer-coarse:min-h-(--control-height-touch)">
          <Radio value={ConflictChoice.theirs}>
            <RadioIndicator />
          </Radio>
          <span>
            <span className="text-muted-foreground">{text.theirs}: </span>
            {shown(field.theirs, resolved, labels)}
          </span>
        </Label>
      </RadioGroup>
      {field.changed === ConflictChange.both ? null : (
        <span className="text-caption text-muted-foreground">
          {text.original}: {shown(field.base, resolved, labels)}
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
  const { labels, resource } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  const client = useQueryClient()
  const [shownConflict, setShownConflict] = useState<{ from: EditConflict<T> | undefined; now: EditConflict<T> }>()
  const [picked, setPicked] = useState<Record<string, ConflictChoice>>({})
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string>()
  const conflict = shownConflict?.from === given && shownConflict !== undefined ? shownConflict.now : given
  const differing = conflict === undefined ? [] : conflictFields(conflict)
  const chosen = { ...defaultChoices(differing), ...picked }
  const resolvedFields = fields ?? resource.fields(FormStage.edit)
  const text = labels.editConflict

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
      <DialogContent data-slot="resource-conflict">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text.description}</DialogDescription>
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
              labels={labels}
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
        <ConflictRoot handle={handle} aria-label={title} data-slot="resource-conflict-agent" className="sr-only" />
      </DialogContent>
    </Dialog>
  )
}

export { ResourceConflictDialog }
export type { ResourceConflictDialogProps }
