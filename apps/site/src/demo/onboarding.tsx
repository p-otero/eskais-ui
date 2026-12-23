import { defineConsent, defineFlow, DraftPersist, FlushOn, type ConsentRecord } from "@eskais/app-sdk/features"
import { msg, type ListScreenProps } from "@eskais/app-sdk"
import { useDataLayer, useText } from "@eskais/app-sdk/react"
import { z } from "zod"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceFlow } from "@/components/ui/resource-flow"

import { customerStatus, seedCountries, type Customer } from "./schemas"
import { customerService } from "./services"

const newCustomer = z.object({
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.coerce.number().int().positive(),
  taxId: z.string().max(20).optional(),
})

type NewCustomer = z.infer<typeof newCustomer> & {
  terms?: ConsentRecord | null
}

export const termsOfService = defineConsent({
  document: "terms",
  version: "2026-11",
  href: "/docs/app-sdk-forms/#consent",
})

/** A new customer in three steps: who they are (an email nobody has yet), billing, and the terms they accept. */
export const newCustomerFlow = defineFlow<NewCustomer>({
  id: "newCustomer",
  schema: newCustomer,
  initial: { name: "", email: "", taxId: "" },
  persist: DraftPersist.local,
  flushOn: [FlushOn.routeChange, FlushOn.pagehide, FlushOn.sessionEnd],
  steps: [
    {
      id: "details",
      fields: ["name", "email"],
      guard: async (values, { signal }) => {
        const found = await customerService.list(
          {
            filter: { email: values.email },
            sort: [],
            size: 1,
            position: { page: 1 },
          },
          { signal },
        )
        return (
          found.items.length === 0 || {
            allowed: false,
            reason: msg("demo.customers.emailTaken"),
          }
        )
      },
    },
    { id: "billing", fields: ["countryId", "taxId"] },
    { id: "terms", consents: [termsOfService] },
  ],
  run: ({ taxId, ...values }, context) =>
    customerService.create({ ...values, ...(taxId ? { taxId } : {}), status: customerStatus.values.active }, context),
})

const countryOptions = seedCountries.map((country) => ({
  value: String(country.id),
  label: country.name,
}))

const customersPath = "/customers"

function Created() {
  const text = useText()
  const { router } = useDataLayer()
  return (
    <Alert tone="success">
      <AlertDescription>
        {text("demo.newCustomer.created")}{" "}
        <Button variant="link" className="h-auto p-0" onClick={() => router?.navigate(customersPath)}>
          {text("demo.newCustomer.toList")}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** `/customers/new`: the onboarding flow instead of the plain form. Its progress resumes after a reload. */
export function NewCustomerScreen({ resource }: ListScreenProps<Customer, number>) {
  const text = useText()
  return (
    <PageLayout variant="workspace" className="max-w-2xl">
      <div className="flex flex-col gap-section">
        <PageHeader title={text("demo.newCustomer.title")} />
        <ResourceFlow
          flow={newCustomerFlow}
          label={text("demo.newCustomer.title")}
          completed={<Created />}
          steps={{
            details: (
              <>
                <FormField name="name" label={resource.fieldLabel("name")}>
                  <Input autoComplete="organization" />
                </FormField>
                <FormField name="email" label={resource.fieldLabel("email")}>
                  <Input type="email" autoComplete="email" />
                </FormField>
              </>
            ),
            billing: (
              <>
                <FormField name="countryId" label={resource.fieldLabel("countryId")}>
                  <NativeSelect options={countryOptions} placeholder={text("demo.newCustomer.chooseCountry")} />
                </FormField>
                <FormField
                  name="taxId"
                  label={resource.fieldLabel("taxId")}
                  description={text("demo.newCustomer.taxIdHint")}
                >
                  <Input />
                </FormField>
              </>
            ),
          }}
        />
      </div>
    </PageLayout>
  )
}
