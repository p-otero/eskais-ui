// @vitest-environment node
import { renderToString } from "react-dom/server"
import { expect, test } from "vitest"

import { SkeletonOf } from "@/components/ui/skeleton-of"

test("the server renders the sample inside the outline, so the first paint already has the component's shape", () => {
  const html = renderToString(
    <SkeletonOf loading label="Loading order">
      <section className="rounded-surface border">
        <h3>Customer name</h3>
      </section>
    </SkeletonOf>,
  )
  expect(html).toContain('aria-busy="true"')
  expect(html).toMatch(/data-slot="skeleton-of-outline"[^>]*><section class="rounded-surface border"><h3>Customer name/)
  expect(html).not.toContain("skeleton-of-sample")
})

test("with loading over, the server renders the children alone", () => {
  const html = renderToString(
    <SkeletonOf loading={false}>
      <p>Lucía Herrera</p>
    </SkeletonOf>,
  )
  expect(html).toBe('<div data-slot="skeleton-of"><p>Lucía Herrera</p></div>')
})
