import { defineConsent, defineFlow, type ConsentRecord } from "@eskais/app-sdk/features"
import { z } from "zod"

import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { ResourceFlow } from "@/components/ui/resource-flow"

import { Backoffice } from "./app-sdk-backoffice"

const terms = defineConsent({
  document: "terms",
  version: "2026-11",
  href: "/docs/app-sdk-forms/#consent",
  title: "terms of service",
})

const signup = z.object({
  name: z.string().min(2).meta({ title: "Name" }),
  email: z.email().meta({ title: "Email" }),
  company: z.string().optional(),
})

type Signup = z.infer<typeof signup> & { terms?: ConsentRecord | null }

const taken = new Set(["ana@example.com"])

const flow = defineFlow<Signup>({
  id: "docs-signup",
  schema: signup,
  initial: { name: "", email: "", company: "" },
  steps: [
    {
      id: "details",
      label: "Details",
      fields: ["name", "email"],
      guard: (values) =>
        taken.has(values.email ?? "") ? { allowed: false, reason: "This email is already registered." } : true,
    },
    { id: "company", label: "Company", fields: ["company"] },
    { id: "terms", label: "Terms", consents: [terms] },
  ],
  run: () => Promise.resolve(),
})

export default function ResourceFlowDemo() {
  return (
    <Backoffice>
      {() => (
        <ResourceFlow
          flow={flow}
          label="Sign up"
          className="w-full max-w-md"
          completed={<p className="text-body">You're in.</p>}
          steps={{
            details: (
              <>
                <FormField name="name" label="Name">
                  <Input />
                </FormField>
                <FormField name="email" label="Email">
                  <Input type="email" />
                </FormField>
              </>
            ),
            company: (
              <FormField name="company" label="Company">
                <Input />
              </FormField>
            ),
          }}
        />
      )}
    </Backoffice>
  )
}
