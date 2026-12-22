"use client"

import { FormStage, type Resource } from "@eskais/app-sdk"

import { LazyPart } from "@/components/ui/lazy-part"
import type { ResourceFormProps } from "@/components/ui/resource-form"
import { controlsOf } from "@/components/ui/use-field-controls"
import { LoadStart, lazyModule, preloadOn } from "@/components/ui/use-lazy-module"

const formModule = lazyModule(() => import("@/components/ui/resource-form"), { start: LoadStart.idle })

// Perf: the controls a form shows are asked for with the form, not once it's here to ask for them.
function formWithControls<T, Id, F>(resource: Resource<T, Id, F>, stage: FormStage, shown?: ReadonlySet<string>) {
  return {
    ...formModule,
    load() {
      const fields = resource.formFields(stage).filter((field) => shown === undefined || shown.has(field.key))
      for (const control of controlsOf(fields)) control.load().catch(() => {})
      return formModule.load()
    },
  }
}

/** For what opens a resource's form (New, Edit): the form and its controls load once it's pointed at or focused. */
function preloadForm<T, Id, F>(resource: Resource<T, Id, F>, stage: FormStage) {
  return preloadOn(formWithControls(resource, stage))
}

/** `ResourceForm`, loaded beside the first screen instead of before it, for a page that opens it later. */
function LazyResourceForm<T, Id, F, Create = Partial<T>>(props: ResourceFormProps<T, Id, F, Create>) {
  const { resource, id, fields, trigger, open, onOpenChange } = props
  const shown = fields && new Set(fields.map((field) => (typeof field === "string" ? field : field.key)))
  const module = formWithControls(resource, id === undefined ? FormStage.create : FormStage.edit, shown)
  const inPlace = trigger === undefined && open === undefined
  if (inPlace) module.load().catch(() => {})
  return (
    <LazyPart module={module} trigger={trigger} open={open} onOpenChange={onOpenChange}>
      {({ ResourceForm }, dialog) => <ResourceForm {...props} {...dialog} />}
    </LazyPart>
  )
}

export { LazyResourceForm, preloadForm }
