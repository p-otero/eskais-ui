"use client"

import type { ResolvedField } from "@eskais/app-sdk"
import { RelationKind } from "@eskais/app-sdk/blocks"
import { useState } from "react"

import { controlOf, lazyControl, type FieldControl, type FieldControlModule } from "@/components/ui/field-parts"
import { useLazyModules } from "@/components/ui/use-lazy-module"

type DrawnField = Pick<ResolvedField<unknown>, "key" | "ui" | "fields" | "relation">

const relatedRowsControl = lazyControl(() => import("@/components/ui/field-lines-control"))

// Spec: the rows of an inline `hasMany` come from `related`, not from a field function, so no field brings their control.
const controlFor = ({ ui, relation }: DrawnField): FieldControl | undefined =>
  controlOf(ui) ?? (relation?.kind === RelationKind.hasMany ? relatedRowsControl : undefined)

const controlsOf = (fields: readonly DrawnField[]): FieldControl[] =>
  fields.flatMap((field) => [...[controlFor(field) ?? []].flat(), ...controlsOf(field.fields ?? [])])

const same = (one: readonly unknown[], other: readonly unknown[]) =>
  one.length === other.length && one.every((entry, index) => entry === other[index])

/** Loads the controls of `fields`, their children's included, and says where they are. */
function useFieldControls(fields: readonly DrawnField[]) {
  const asked = [...new Set(controlsOf(fields))]
  const [modules, setModules] = useState(asked)
  if (!same(modules, asked)) setModules(asked)
  return { modules, status: useLazyModules(modules) }
}

/** The control that draws `field`, once `useFieldControls` says they're here. */
function loadedControl(field: DrawnField): FieldControlModule {
  const control = controlFor(field)
  if (control === undefined)
    throw new Error(
      `The field "${field.key}" has no control. Import the field from @/components/ui/fields: it brings its cell, control and filter`,
    )
  const module = control.loaded()
  if (module === undefined)
    throw new Error(`The control of the field "${field.key}" hasn't loaded: wait for useFieldControls.`)
  return module
}

export { controlsOf, loadedControl, useFieldControls }
export type { DrawnField }
