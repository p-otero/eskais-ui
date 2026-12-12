import { useState } from "react"

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { SignaturePad, SignatureKind, type SignatureValue } from "@/components/ui/signature-pad"

function summary(value: SignatureValue | null) {
  if (!value) return "Not signed yet."
  return value.kind === SignatureKind.typed
    ? `Typed as ${value.text}.`
    : `Drawn in ${String(value.strokes.length)} ${value.strokes.length === 1 ? "stroke" : "strokes"}.`
}

export default function SignaturePadDemo() {
  const [signature, setSignature] = useState<SignatureValue | null>(null)
  return (
    <div className="flex w-full max-w-md flex-col gap-items">
      <Field>
        <FieldLabel>Signature</FieldLabel>
        <SignaturePad
          name="signature"
          required
          placeholder="Sign here"
          value={signature}
          onValueChange={setSignature}
        />
        <FieldDescription>Draw it, or choose Type to write your name.</FieldDescription>
      </Field>
      <p className="text-body-sm text-muted-foreground" aria-live="polite">
        {summary(signature)}
      </p>
    </div>
  )
}
