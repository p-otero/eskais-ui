import {
  defineApp,
  defineNav,
  defineResource,
  memoryRouter,
  navItem,
  readOnlyService,
  ResourceAction,
} from "@eskais/app-sdk"
import { ScreenKind } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { NavScreen } from "@/components/ui/nav-screen"
import { data, text, number } from "@/components/ui/fields"

afterEach(cleanup)

const plan = z.object({ id: z.string(), plan: z.string(), seats: z.number() })
type Subscription = z.infer<typeof plan>

function subscriptionOf() {
  const get = vi.fn((_id: string) => Promise.resolve<Subscription>({ id: "sub_1", plan: "Team", seats: 12 }))
  const subscription = defineResource("subscription", {
    one: "Subscription",
    other: "Subscription",
    service: readOnlyService<Subscription>({ get: (id) => get(id) }),
    title: (row) => row.plan,
    fields: {
      id: data(z.string()),
      plan: text(),
      seats: number(),
    },
  })
  return { subscription, get }
}

describe("a resource whose service only gets", () => {
  test("is one record at its own path, read with no id, and its nav item asks for get", () => {
    const { subscription } = subscriptionOf()
    expect(subscription.match("/subscription")).toEqual({ screen: ScreenKind.detail, id: "" })
    expect(subscription.match("/subscription/sub_1")).toEqual({ screen: ScreenKind.detail, id: "sub_1" })
    expect(navItem(subscription)).toMatchObject({ to: "/subscription", can: ResourceAction.get })
  })

  test("NavScreen shows its record at /subscription", async () => {
    const { subscription, get } = subscriptionOf()
    const nav = defineNav({ items: [navItem(subscription)] })
    render(
      <DataLayer
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        app={defineApp({ resources: [subscription] })}
        user={{ id: 1 }}
        router={memoryRouter("/subscription")}
      >
        <NavScreen nav={nav} />
      </DataLayer>,
    )
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Team")
    expect(get).toHaveBeenCalledWith("")
    expect(screen.queryByRole("table")).toBeNull()
  })
})
