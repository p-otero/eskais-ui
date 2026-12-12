import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { SignaturePad, isEmptySignature, signatureToPng, type SignatureValue } from "@/components/ui/signature-pad"

import { Section } from "../section"

function SignaturePadSection() {
  const [signature, setSignature] = useState<SignatureValue | null>(null)
  const [exported, setExported] = useState("")
  return (
    <Section
      title="Signature pad"
      description="Draw with a mouse, pen or finger (pen pressure sets the width), or type a name instead. Undo, Clear (an agent's clear waits for a person) and a PNG export."
    >
      <div className="flex w-full max-w-md flex-col gap-items">
        <Field>
          <FieldLabel>Delivery signature</FieldLabel>
          <SignaturePad
            name="signature"
            required
            placeholder="Sign here"
            value={signature}
            onValueChange={setSignature}
          />
          <FieldDescription>Signed by the person receiving the parcel.</FieldDescription>
        </Field>
        <div className="flex items-center gap-items">
          <Button
            variant="secondary"
            disabled={isEmptySignature(signature)}
            onClick={() => {
              if (signature) setExported(signatureToPng(signature, { width: 300 }))
            }}
          >
            Export PNG
          </Button>
          {exported ? (
            <img
              src={exported}
              alt="Exported signature"
              width={150}
              height={50}
              className="rounded-md border bg-white"
            />
          ) : null}
        </div>
      </div>
    </Section>
  )
}

export { SignaturePadSection }
