import { defineConsent, withConsents } from "@eskais/app-sdk/features"
import { z } from "zod"

import { Form, FormActions, FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { ConsentField } from "@/components/ui/resource-consent"

import { Backoffice } from "./app-sdk-backoffice"

const terms = defineConsent({
  document: "terms",
  version: "2026-11",
  href: "/docs/app-sdk-forms/#consent",
  title: "terms of service",
})

const schema = withConsents(z.object({ email: z.email() }), [terms])

export default function ResourceConsentDemo() {
  return (
    <Backoffice>
      {() => (
        <Form
          schema={schema}
          onSubmit={() => {}}
          label="Create account"
          className="flex w-full max-w-md flex-col gap-group"
        >
          <FormField name="email" label="Email">
            <Input type="email" />
          </FormField>
          <ConsentField consent={terms} showVersion />
          <FormActions labels={{ submit: "Create account" }} />
        </Form>
      )}
    </Backoffice>
  )
}
