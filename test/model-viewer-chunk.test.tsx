import { act, render, screen, waitFor, within } from "@testing-library/react"
import { beforeAll, expect, test, vi } from "vitest"

import { ModelScan } from "@/components/ui/model-scan"
import { ModelViewer } from "@/components/ui/model-viewer"

vi.mock("@/components/ui/model-viewer-scene", () => {
  throw new Error("Failed to fetch dynamically imported module")
})

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({ getExtension: () => null })) as never
})

test("a scene chunk that doesn't load fails the viewer with its message, and the page stays", async () => {
  const onError = vi.fn()
  render(<ModelViewer model="figure.glb" alt="A figure" poster="poster.png" onError={onError} />)
  await waitFor(() => expect(onError).toHaveBeenCalledOnce())
  expect(document.querySelector('[data-slot="model-viewer"]')?.getAttribute("data-status")).toBe("error")
  const viewer = document.querySelector<HTMLElement>('[data-slot="model-viewer"]')!
  expect(within(viewer).getByText("The 3D model could not be loaded.")).toBeTruthy()
})

test("ModelScan offers its toolbar at ready without 3D, so Download and Start over stay reachable", async () => {
  render(
    <ModelScan
      src="photo.png"
      alt="A photo"
      stage="ready"
      model="figure.glb"
      onStartOver={() => {}}
      onDownload={() => {}}
    />,
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  expect(await screen.findByRole("button", { name: "Download 3D model" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Start over" })).toBeTruthy()
})
