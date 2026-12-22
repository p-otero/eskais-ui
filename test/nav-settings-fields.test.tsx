import { ChoiceControl, defineLocale, defineValues, httpServiceError, ServiceFailure } from "@eskais/app-sdk"
import { defineSettings, remotePreferences } from "@eskais/app-sdk/settings"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"
import * as zm from "zod/mini"

import { choice, text } from "@/components/ui/fields"
import { NavSettings } from "@/components/ui/nav-settings"
import { ToastStack } from "@/components/ui/toast"

const locale = defineLocale("es", { base: es })

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer locale={locale}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const defaults = { company_name: "Larkfield", payment_terms: "30" } as const

const schemas = { zod: z.string().max(40), "zod/mini": zm.string().check(zm.maxLength(40)) }

const refused = new ServiceFailure(
  httpServiceError(422, {
    error: { code: "invalid", message: "Check the fields.", fields: { company_name: "Already taken." } },
  }),
)

const companySettings = (schema: (typeof schemas)[keyof typeof schemas], set: () => Promise<unknown>) =>
  defineSettings({
    id: "company",
    fields: {
      company_name: text({ label: "Company name", required: true, schema }),
      payment_terms: choice(defineValues({ "14": "14 days", "30": "30 days" }), {
        label: "Payment terms",
        required: true,
        control: ChoiceControl.select,
      }),
    },
    defaults,
    crossTab: false,
    storage: remotePreferences({ get: () => Promise.resolve(defaults), set }),
  })

afterEach(cleanup)

describe.each(["zod", "zod/mini"] as const)("NavSettings over %s", (name) => {
  test("draws the declared fields", async () => {
    render(
      <Layer>
        <NavSettings settings={companySettings(schemas[name], () => Promise.resolve(undefined))} />
      </Layer>,
    )
    expect(await screen.findByRole("textbox", { name: "Company name" })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Payment terms" })).toBeTruthy()
  })

  test("a 422's field errors land at their fields", async () => {
    const user = userEvent.setup({ delay: null })
    const settings = companySettings(schemas[name], () => Promise.reject(refused))
    render(
      <Layer>
        <NavSettings settings={settings} />
      </Layer>,
    )
    await waitFor(() => expect(settings.getSnapshot().loaded).toBe(true))
    const input = screen.getByRole("textbox", { name: "Company name" })
    await user.clear(input)
    await user.type(input, "Acme")
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(input.getAttribute("aria-invalid")).toBe("true"))
    expect(screen.getByText("Already taken.")).toBeTruthy()
  })
})
