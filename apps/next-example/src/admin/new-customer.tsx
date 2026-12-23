"use client"

import { defineConsent, defineFlow, DraftPersist, FlushOn, type ConsentRecord } from "@eskais/app-sdk/features"
import { msg, type ListScreenProps } from "@eskais/app-sdk"
import { useDataLayer, useResourceOptions } from "@eskais/app-sdk/react"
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

import { countries } from "./countries"
import { customerStatus, type Customer } from "./schemas"
import { customerService } from "./services"

const newCustomer = z.object({
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.coerce.number().int().positive(),
  taxId: z.string().max(20).optional(),
})

type NewCustomer = z.infer<typeof newCustomer> & { terms?: ConsentRecord | null }

export const termsOfService = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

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
  run: ({ taxId, ...values }, context) =>
    customerService.create({ ...values, ...(taxId ? { taxId } : {}), status: customerStatus.values.active }, context),
})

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

export function NewCustomerScreen({ resource }: ListScreenProps<Customer, number>) {
  const t = useTranslations("app.newCustomer")
  const countryOptions = useResourceOptions(countries).options
  return (
    <PageLayout header={<PageHeader title={t("title")} />}>
      <ResourceFlow
        flow={newCustomerFlow}
        label={t("title")}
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
                <NativeSelect options={countryOptions} placeholder={t("chooseCountry")} />
              </FormField>
              <FormField name="taxId" label={resource.fieldLabel("taxId")} description={t("taxIdHint")}>
                <Input />
              </FormField>
            </>
          ),
        }}
      />
    </PageLayout>
  )
}
