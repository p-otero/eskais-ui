import { readFileSync } from "node:fs"

import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { DocumentViewer } from "@/components/ui/document-viewer"
import { documentViewer, parseZoom, zoomStep } from "@/components/ui/document-viewer-primitive"
import { sanitize } from "@/components/ui/use-document-viewer-docx"

import { axeViolations } from "./axe"

const agent = createAgent()

const fixture = (name: string) => {
  const buffer = readFileSync(`test/fixtures/document-viewer/${name}`)
  return new Uint8Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength))
}
const csv = (text: string, name = "sales.csv") => new File([new TextEncoder().encode(text)], name, { type: "text/csv" })

// Workaround: jsdom has no scrolling, so the viewer's jumps to a page or a match land nowhere.
Element.prototype.scrollTo ??= function scrollTo() {}

beforeEach(() => {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:file"), revokeObjectURL: vi.fn() }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

test("primitive: pages, zoom steps, matches and download within what the document offers", async () => {
  const onPageChange = vi.fn()
  const onDownload = vi.fn()
  const save = vi.fn()
  const view = mount(
    documentViewer,
    { status: "ready", kind: "pdf", onPageChange, onDownload, save },
    `<root aria-label="Report"></root>`,
  )
  try {
    view.api.report({ pageCount: 3, scale: 1 })
    expect(view.api.nextPage()).toBe(true)
    expect(view.state.page).toBe(2)
    expect(onPageChange).toHaveBeenCalledWith(2, expect.objectContaining({ reason: "imperative" }))
    expect(view.api.goToPage("3")).toBe(true)
    expect(() => view.api.nextPage()).toThrow("nextPage isn't available on the last page.")
    expect(view.api.nextPage({ reason: "item-press" })).toBe(false)
    expect(() => view.api.goToPage(9)).toThrow("goToPage takes a page from 1 to 3.")
    const jumps = view.state.jump
    expect(view.api.goToPage(3)).toBe(true)
    expect(view.state.jump).toBe(jumps + 1)

    expect(view.api.setZoom("150%")).toBe(true)
    expect(view.state.zoom).toBe(1.5)
    expect(() => view.api.setZoom(9)).toThrow('setZoom takes "fit-width" or a scale from 0.25 to 5')
    expect(parseZoom("fit")).toBe("fit-width")
    expect(parseZoom("200")).toBe(2)
    expect(zoomStep(1, 1)).toBe(1.1)
    expect(zoomStep(1, -1)).toBe(0.9)

    expect(() => view.api.nextMatch()).toThrow("nextMatch isn't available with nothing searched.")
    view.api.search("revenue")
    view.api.reportMatches(2)
    expect(view.state.match).toBe(0)
    view.api.nextMatch()
    view.api.nextMatch()
    expect(view.state.match).toBe(0)
    view.api.previousMatch()
    expect(view.state.match).toBe(1)

    expect(view.api.download()).toBe(true)
    expect(onDownload).toHaveBeenCalledOnce()
    expect(save).toHaveBeenCalledOnce()
    view.api.pageInView(1)
    expect(view.state.page).toBe(1)
    expect(onPageChange).toHaveBeenLastCalledWith(1, expect.objectContaining({ reason: "scroll" }))
  } finally {
    view.unmount()
  }
})

test("primitive: an app that cancels the download keeps the file", () => {
  const save = vi.fn()
  const view = mount(
    documentViewer,
    { status: "ready", kind: "csv", save, onDownload: (_name, details) => details.cancel() },
    `<root aria-label="Sales"></root>`,
  )
  try {
    expect(() => view.api.download()).toThrow("download was refused by the app.")
    expect(view.api.download({ reason: "item-press" })).toBe(false)
    expect(save).not.toHaveBeenCalled()
  } finally {
    view.unmount()
  }
})

test("primitive: renders on the server", () => {
  checkServer(documentViewer, { status: "ready", kind: "pdf" }, `<root aria-label="Report"></root>`)
})

test("a CSV file shows as a grid with column letters, row numbers and its own search", async () => {
  const user = userEvent.setup()
  render(
    <main>
      <DocumentViewer source={csv("region,q1\nNorth,1250\nSouth,980\n")} />
    </main>,
  )
  const grid = await screen.findByRole("table", { name: "sales.csv" })
  expect(within(grid).getByRole("columnheader", { name: "A" })).toBeTruthy()
  expect(within(grid).getByRole("cell", { name: "North" })).toBeTruthy()
  expect(within(grid).getByRole("rowheader", { name: "2" })).toBeTruthy()
  expect(screen.queryByRole("group", { name: "Pages" })).toBeNull()
  expect(screen.queryByRole("tablist")).toBeNull()

  const search = screen.getByRole("searchbox", { name: "Find in document" })
  await user.type(search, "th{Enter}")
  await waitFor(() => expect(screen.getByText("1 of 2")).toBeTruthy())
  expect(within(grid).getByRole("cell", { name: "North" }).hasAttribute("data-current-match")).toBe(true)
  await user.click(screen.getByRole("button", { name: "Next match" }))
  expect(within(grid).getByRole("cell", { name: "South" }).hasAttribute("data-current-match")).toBe(true)
  expect(await axeViolations(document.body)).toEqual([])
})

test("a workbook shows its sheets as tabs", async () => {
  const user = userEvent.setup()
  const onSheetChange = vi.fn()
  render(<DocumentViewer source={new File([fixture("book.xlsx")], "book.xlsx")} onSheetChange={onSheetChange} />)
  expect(await screen.findByRole("cell", { name: "North" })).toBeTruthy()
  const tabs = screen.getByRole("tablist", { name: "Sheets" })
  await user.click(within(tabs).getByRole("tab", { name: "Notes" }))
  expect(await screen.findByRole("cell", { name: "Café crème" })).toBeTruthy()
  expect(onSheetChange).toHaveBeenCalledWith(1, expect.objectContaining({ reason: "item-press" }))
})

test("download saves the loaded file under its name", async () => {
  const user = userEvent.setup()
  const onDownload = vi.fn()
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
  render(<DocumentViewer source={csv("a,b\n1,2")} onDownload={onDownload} />)
  await screen.findByRole("table")
  await user.click(screen.getByRole("button", { name: "Download" }))
  expect(onDownload).toHaveBeenCalledOnce()
  expect(click).toHaveBeenCalledOnce()
  expect(URL.createObjectURL).toHaveBeenCalledOnce()
  click.mockRestore()
})

test("legacy Office files get the unsupported state with a download, and nothing is converted", async () => {
  render(<DocumentViewer source={new File([new Uint8Array([1, 2, 3])], "minutes.doc")} />)
  expect(await screen.findByText("This file can't be previewed")).toBeTruthy()
  expect(screen.getAllByRole("button", { name: "Download" }).length).toBeGreaterThan(0)
})

test("a source that fails to load shows the error with a retry through the same fetch", async () => {
  const user = userEvent.setup()
  const fetch = vi.fn(async () => new Response("", { status: 503 }))
  const onError = vi.fn()
  render(<DocumentViewer source="/files/7" name="q1.csv" fetch={fetch} onError={onError} />)
  expect(await screen.findByRole("alert")).toBeTruthy()
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }))
  fetch.mockResolvedValueOnce(new Response("a,b\n1,2", { headers: { "content-type": "text/csv" } }))
  await user.click(screen.getByRole("button", { name: "Try again" }))
  expect(await screen.findByRole("table", { name: "q1.csv" })).toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch).toHaveBeenLastCalledWith("/files/7", expect.objectContaining({ signal: expect.any(AbortSignal) }))
})

test("an agent reads the viewer and pages through a workbook's sheets and matches", async () => {
  render(<DocumentViewer source={new File([fixture("book.xlsx")], "book.xlsx")} label="Q1 workbook" />)
  await screen.findByRole("cell", { name: "North" })

  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const viewer = components.find((entry) => entry.component === "document-viewer")
  expect(viewer?.label).toBe("Q1 workbook")
  expect(viewer).toMatchObject({ sheet: 0, query: "", zoom: "fit-width" })
  expect(components.find((entry) => entry.component === "tabs")?.label).toBe("Sheets")
  expect(viewer?.actions).toEqual(
    expect.arrayContaining(["selectSheet", "search", "nextMatch", "setZoom", "download", "goToPage"]),
  )

  let result = await agent.act({ steps: [{ ref: "Q1 workbook", action: "selectSheet", args: ["Notes"] }] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(await screen.findByRole("cell", { name: "Café crème" })).toBeTruthy()

  result = await agent.act({ steps: [{ ref: "Q1 workbook", action: "selectSheet", args: [0] }] })
  expect(result.ok, result.error?.message).toBe(true)
  result = await agent.act({ steps: [{ ref: "Q1 workbook", action: "search", args: ["south"] }] })
  expect(result.ok, result.error?.message).toBe(true)
  await waitFor(() => expect(screen.getByText("1 of 1")).toBeTruthy())

  result = await agent.act({ steps: [{ ref: "Q1 workbook", action: "goToPage", args: [2] }] })
  expect(result.ok).toBe(false)
  expect(result.error?.message).toContain("goToPage isn't available for a spreadsheet, which has no pages.")
  result = await agent.act({ steps: [{ ref: "Q1 workbook", action: "selectSheet", args: ["Missing"] }] })
  expect(result.ok).toBe(false)
  expect(result.error?.message).toContain('selectSheet takes one of "Revenue", "Notes"')
})

test("docx: links, sources and styles that load or run anything are dropped", () => {
  const host = document.createElement("div")
  const root = host.attachShadow({ mode: "open" })
  root.innerHTML = [
    `<style>@import url("https://evil.test/a.css"); p { background: url(https://evil.test/x.png) }</style>`,
    `<a href="javascript:alert(1)">bad</a><a href="https://example.com">good</a><a href="#part">inside</a>`,
    `<img src="https://evil.test/track.png"><img src="blob:local">`,
    `<p onclick="alert(1)" style="background: url(https://evil.test/y.png)">text</p>`,
    `<iframe srcdoc="<script>alert(1)</script>"></iframe><script>alert(1)</script>`,
  ].join("")
  sanitize(root)
  const links = root.querySelectorAll("a")
  expect(links[0]!.hasAttribute("href")).toBe(false)
  expect(links[1]!.getAttribute("rel")).toBe("noopener noreferrer nofollow")
  expect(links[1]!.getAttribute("target")).toBe("_blank")
  expect(links[2]!.hasAttribute("target")).toBe(false)
  const images = root.querySelectorAll("img")
  expect(images[0]!.hasAttribute("src")).toBe(false)
  expect(images[1]!.getAttribute("src")).toBe("blob:local")
  const paragraph = root.querySelector("p")!
  expect(paragraph.hasAttribute("onclick")).toBe(false)
  expect(paragraph.getAttribute("style")).not.toContain("evil")
  expect(root.querySelector("iframe, script")).toBeNull()
  expect(root.querySelector("style")!.textContent).not.toContain("evil")
})

test("docx: renders the document's pages into a shadow root", async () => {
  render(<DocumentViewer source={new File([fixture("report.docx")], "report.docx")} />)
  const host = await screen.findByRole("document", { name: "report.docx" })
  await waitFor(() => expect(host.shadowRoot?.textContent).toContain("Quarterly report"), { timeout: 5000 })
  await act(async () => {})
  expect(host.shadowRoot!.querySelectorAll("section.docx").length).toBe(2)
  expect(screen.getByRole("group", { name: "Pages" })).toBeTruthy()
  expect(agent.snapshot().find((entry) => entry.component === "document-viewer")).toMatchObject({ page: 1, max: 2 })
  const link = host.shadowRoot!.querySelector("a[href^='https']")
  expect(link?.getAttribute("rel")).toBe("noopener noreferrer nofollow")
})

test("docx: the pages show only once the loading placeholder is gone", async () => {
  const shownWhileLoading: boolean[] = []
  const attachShadow = Element.prototype.attachShadow
  vi.spyOn(Element.prototype, "attachShadow").mockImplementation(function attach(this: Element, init) {
    const root = attachShadow.call(this, init)
    new MutationObserver(() => {
      const pages = root.querySelector<HTMLElement>("section.docx")?.closest<HTMLElement>("div:not(.docx-wrapper)")
      if (pages && pages.style.visibility !== "hidden")
        shownWhileLoading.push(document.querySelector("[data-slot=document-viewer-loading]") !== null)
    }).observe(root, { subtree: true, childList: true, attributes: true })
    return root
  })
  render(<DocumentViewer source={new File([fixture("report.docx")], "report.docx")} />)
  await screen.findByRole("group", { name: "Pages" }, { timeout: 5000 })
  await waitFor(() => expect(shownWhileLoading.length).toBeGreaterThan(0))
  expect(shownWhileLoading).not.toContain(true)
  vi.restoreAllMocks()
})
