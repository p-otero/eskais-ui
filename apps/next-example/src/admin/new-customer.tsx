"use client"

import { defineConsent, defineFlow, DraftPersist, FlushOn, msg, type ConsentRecord } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useTranslations } from "next-intl"
import { z } from "zod"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Link } from "@/components/ui/link"
import { NativeSelect } from "@/components/ui/native-select"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceFlow } from "@/components/ui/resource-flow"

import { CustomerStatus, seedCountries } from "./schemas"
import { customerService } from "./services"

const newCustomer = z.object({
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.coerce.number().int().positive(),
  taxId: z.string().max(20).optional(),
})

type NewCustomer = z.infer<typeof newCustomer> & { terms?: ConsentRecord | null }

export const termsOfService = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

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
          { filter: { email: values.email }, sort: [], size: 1, position: { page: 1 } },
          { signal },
        )
        return found.items.length === 0 || { allowed: false, reason: msg("customers.emailTaken") }
      },
    },
    { id: "billing", fields: ["countryId", "taxId"] },
    { id: "terms", consents: [termsOfService] },
  ],
  onComplete: ({ taxId, ...values }, context) =>
    customerService.create({ ...values, ...(taxId ? { taxId } : {}), status: CustomerStatus.active }, context),
})

const countries = seedCountries.map((country) => ({ value: String(country.id), label: country.name }))

const customersPath = "/customers"

function Created() {
  const t = useTranslations("app.newCustomer")
  const { router } = useDataLayer()
  return (
    <Alert tone="success">
      <AlertDescription>
        {t("created")}{" "}
        <Link href={customersPath} onFollow={() => router?.navigate(customersPath)}>
          {t("toList")}
        </Link>
      </AlertDescription>
    </Alert>
  )
}

/** `/customers/new`: the onboarding flow instead of the plain form. Its progress resumes after a reload. */
export function NewCustomerScreen() {
  const t = useTranslations("app.newCustomer")
  const fields = useTranslations("eskais.resources.customers.fields")
  return (
    <PageLayout header={<PageHeader title={t("title")} />}>
      <ResourceFlow
        flow={newCustomerFlow}
        label={t("title")}
        completed={<Created />}
        steps={{
          details: (
            <>
              <FormField name="name" label={fields("name")}>
                <Input autoComplete="organization" />
              </FormField>
              <FormField name="email" label={fields("email")}>
                <Input type="email" autoComplete="email" />
              </FormField>
            </>
          ),
          billing: (
            <>
              <FormField name="countryId" label={fields("countryId")}>
                <NativeSelect options={countries} placeholder={t("chooseCountry")} />
              </FormField>
              <FormField name="taxId" label={fields("taxId")} description={t("taxIdHint")}>
                <Input />
              </FormField>
            </>
          ),
        }}
      />
    </PageLayout>
  )
}
