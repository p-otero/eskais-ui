import { z } from "zod"

import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { FormField } from "@/components/ui/form"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

const fieldNames = Array.from({ length: 12 }, (_, index) => `Field ${String(index + 1)}`)

function FormBody({ fields }: { fields: string[] }) {
  return (
    <>
      {fields.map((name) => (
        <Field key={name}>
          <FieldLabel>{name}</FieldLabel>
          <Input />
        </Field>
      ))}
      <Field>
        <FieldLabel>Last note</FieldLabel>
        <Textarea />
      </Field>
    </>
  )
}

function PlainDialog({ label, fields }: { label: string; fields: string[] }) {
  return (
    <Dialog>
      <DialogTrigger>{label}</DialogTrigger>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit the run</DialogTitle>
          <DialogDescription>Every field is optional.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <FormBody fields={fields} />
        </DialogBody>
        <DialogFooter>
          <DialogClose>Cancel</DialogClose>
          <DialogClose variant="default">Save</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const schema = z.object(Object.fromEntries(fieldNames.map((name) => [name, z.string()])))

function LongFormDialog() {
  return (
    <FormDialog
      schema={schema}
      defaultValues={Object.fromEntries(fieldNames.map((name) => [name, ""]))}
      trigger="Open long form dialog"
      title="New run"
      submitLabel="Create run"
      cancelLabel="Cancel"
      onSubmit={() => {}}
    >
      {fieldNames.map((name) => (
        <FormField key={name} name={name} label={name}>
          <Input />
        </FormField>
      ))}
      <Field>
        <FieldLabel>Last note</FieldLabel>
        <Textarea />
      </Field>
    </FormDialog>
  )
}

function DialogBodyCheck() {
  return (
    <main className="flex flex-wrap gap-items p-inset-surface">
      <PlainDialog label="Open long dialog" fields={fieldNames} />
      <PlainDialog label="Open short dialog" fields={fieldNames.slice(0, 1)} />
      <LongFormDialog />
    </main>
  )
}

export { DialogBodyCheck }
