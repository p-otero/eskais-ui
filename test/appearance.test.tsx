import { readFileSync } from "node:fs"

import { act, render } from "@testing-library/react"
import { createCookieStorage, createLocalStorage } from "@ui-sdk/core"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import { Appearance, appearanceScript, createAppearance, withoutTransitions } from "@/components/ui/appearance"

type Listener = (event: { matches: boolean }) => void
const listeners = new Set<Listener>()
const query = {
  matches: false,
  media: "(prefers-color-scheme: dark)",
  addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
  removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
  addListener: (listener: Listener) => listeners.add(listener),
  removeListener: (listener: Listener) => listeners.delete(listener),
}
window.matchMedia = (() => query) as unknown as typeof window.matchMedia

function prefersDark(matches: boolean) {
  query.matches = matches
  act(() => {
    for (const listener of listeners) listener({ matches })
  })
}

const html = document.documentElement
const dark = () => html.classList.contains("dark")

afterEach(() => {
  prefersDark(false)
  html.classList.remove("dark")
  html.removeAttribute("data-theme")
  html.removeAttribute("data-palette")
  html.removeAttribute("data-color-scheme")
  html.removeAttribute("data-density")
  html.removeAttribute("data-radius")
  html.removeAttribute("data-appearance-switching")
  localStorage.clear()
})

test("system follows the browser's color scheme as it changes", () => {
  render(<Appearance appearance={createAppearance()} />)
  expect(dark()).toBe(false)
  expect(html.getAttribute("data-color-scheme")).toBe("system")
  prefersDark(true)
  expect(dark()).toBe(true)
  prefersDark(false)
  expect(dark()).toBe(false)
})

test("an explicit light or dark ignores the browser, and set() switches it", () => {
  prefersDark(true)
  const appearance = createAppearance({ colorScheme: "light" })
  render(<Appearance appearance={appearance} />)
  expect(dark()).toBe(false)
  act(() => void appearance.colorScheme.set("dark"))
  expect(dark()).toBe(true)
  prefersDark(false)
  expect(dark()).toBe(true)
})

test("the theme sets data-theme on <html>, and default leaves it off", () => {
  const appearance = createAppearance({ theme: "compact" })
  render(<Appearance appearance={appearance} />)
  expect(html.getAttribute("data-theme")).toBe("compact")
  act(() => void appearance.theme.set("glass"))
  expect(html.getAttribute("data-theme")).toBe("glass")
  act(() => void appearance.theme.set("default"))
  expect(html.hasAttribute("data-theme")).toBe(false)
})

test("the palette sets data-palette on <html>, and default leaves it off", () => {
  const appearance = createAppearance({ palette: "blue" })
  render(<Appearance appearance={appearance} />)
  expect(html.getAttribute("data-palette")).toBe("blue")
  act(() => void appearance.palette.set("orange"))
  expect(html.getAttribute("data-palette")).toBe("orange")
  act(() => void appearance.palette.set("default"))
  expect(html.hasAttribute("data-palette")).toBe(false)
})

test("apply() writes the choice synchronously, before anything renders", () => {
  prefersDark(true)
  createAppearance({ theme: "glass" }).apply()
  expect(dark()).toBe(true)
  expect(html.getAttribute("data-theme")).toBe("glass")
})

test("apply() marks an explicit light choice, which opts out of the CSS dark fallback", () => {
  prefersDark(true)
  const appearance = createAppearance({ colorScheme: "light" })
  appearance.apply()
  expect(dark()).toBe(false)
  expect(html.getAttribute("data-color-scheme")).toBe("light")
  act(() => void appearance.colorScheme.set("system"))
  appearance.apply()
  expect(dark()).toBe(true)
  expect(html.getAttribute("data-color-scheme")).toBe("system")
})

test("density and radius are two attributes on <html>, each set on its own, and default leaves them off", () => {
  const appearance = createAppearance({ density: "compact", radius: "sm" })
  render(<Appearance appearance={appearance} />)
  expect(html.getAttribute("data-density")).toBe("compact")
  expect(html.getAttribute("data-radius")).toBe("sm")
  act(() => void appearance.radius.set("full"))
  expect(html.getAttribute("data-density")).toBe("compact")
  expect(html.getAttribute("data-radius")).toBe("full")
  act(() => void appearance.density.set("default"))
  expect(html.hasAttribute("data-density")).toBe(false)
  expect(html.getAttribute("data-radius")).toBe("full")
  act(() => void appearance.radius.set("default"))
  expect(html.hasAttribute("data-radius")).toBe(false)
})

test("density and radius are kept between visits, and a value that isn't a step is ignored", () => {
  const storage = { density: createLocalStorage("test-density"), radius: createLocalStorage("test-radius") }
  const first = createAppearance({ storage })
  act(() => void first.density.set("compact"))
  act(() => void first.radius.set("none"))
  createAppearance({ storage }).apply()
  expect(html.getAttribute("data-density")).toBe("compact")
  expect(html.getAttribute("data-radius")).toBe("none")
  localStorage.setItem("test-radius", "huge")
  html.removeAttribute("data-radius")
  html.removeAttribute("data-appearance-switching")
  createAppearance({ storage }).apply()
  expect(html.hasAttribute("data-radius")).toBe(false)
})

function runScript(source: string) {
  new Function(source)()
}

test("appearanceScript writes the saved choices before the first paint, as apply() would", () => {
  prefersDark(true)
  localStorage.setItem("script-scheme", "light")
  localStorage.setItem("script-density", "compact")
  localStorage.setItem("script-radius", "default")
  localStorage.setItem("script-theme", "glass")
  html.setAttribute("data-radius", "sm")
  const appearance = createAppearance({
    storage: {
      colorScheme: createLocalStorage("script-scheme"),
      density: createLocalStorage("script-density"),
      radius: createLocalStorage("script-radius"),
      theme: createLocalStorage("script-theme"),
    },
  })
  runScript(appearanceScript(appearance))
  expect(dark()).toBe(false)
  expect(html.getAttribute("data-color-scheme")).toBe("light")
  expect(html.getAttribute("data-density")).toBe("compact")
  expect(html.hasAttribute("data-radius")).toBe(false)
  expect(html.getAttribute("data-theme")).toBe("glass")
  expect(html.hasAttribute("data-palette")).toBe(false)
})

test("appearanceScript falls back to the defaults for a value that isn't allowed, and follows a dark system", () => {
  prefersDark(true)
  localStorage.setItem("script-density", "huge")
  const appearance = createAppearance({
    density: "compact",
    storage: { density: createLocalStorage("script-density") },
  })
  runScript(appearanceScript(appearance))
  expect(dark()).toBe(true)
  expect(html.getAttribute("data-color-scheme")).toBe("system")
  expect(html.getAttribute("data-density")).toBe("compact")
})

test("appearanceScript reads a cookie storage, and escapes what it embeds", () => {
  document.cookie = "script-palette=blue; path=/"
  const appearance = createAppearance({ storage: { palette: createCookieStorage("script-palette") } })
  runScript(appearanceScript(appearance))
  expect(html.getAttribute("data-palette")).toBe("blue")
  document.cookie = "script-palette=; path=/; max-age=0"
  const themed = createAppearance({ themes: ["default", "</script><b>"] })
  expect(appearanceScript(themed)).not.toContain("</script>")
})

test("<Appearance> renders the script in the server's HTML, and leaves it out with script={false}", () => {
  const appearance = createAppearance()
  expect(renderToString(<Appearance appearance={appearance} />)).toContain('data-slot="appearance-script"')
  expect(renderToString(<Appearance appearance={appearance} script={false} />)).not.toContain("appearance-script")
  const { container } = render(<Appearance appearance={appearance} />)
  expect(container.querySelector("script")).toBeNull()
})

test("a change turns transitions off on <html> until the next frame, once the new look is computed", () => {
  const frames: FrameRequestCallback[] = []
  const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback))
  const computed = vi.spyOn(window, "getComputedStyle")
  const appearance = createAppearance()
  const stop = appearance.connect()
  expect(html.hasAttribute("data-appearance-switching")).toBe(false)
  expect(frames).toHaveLength(0)
  const observer = new MutationObserver(() => {})
  observer.observe(html, { attributeFilter: ["data-appearance-switching", "data-theme"] })
  appearance.theme.set("compact")
  const order = observer.takeRecords().map((record) => record.attributeName)
  expect(order.slice(0, 2)).toEqual(["data-appearance-switching", "data-theme"])
  expect(html.hasAttribute("data-appearance-switching")).toBe(true)
  expect(computed).toHaveBeenCalledWith(html)
  appearance.colorScheme.set("dark")
  expect(dark()).toBe(true)
  expect(frames).toHaveLength(2)
  for (const callback of frames.splice(0)) callback(0)
  expect(html.hasAttribute("data-appearance-switching")).toBe(false)
  observer.disconnect()
  stop()
  frame.mockRestore()
  computed.mockRestore()
})

test("a system scheme change under an explicit choice leaves the page as it is", () => {
  const frames: FrameRequestCallback[] = []
  const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback))
  const appearance = createAppearance({ colorScheme: "light" })
  const stop = appearance.connect()
  const observer = new MutationObserver(() => {})
  observer.observe(html, { attributes: true })
  prefersDark(true)
  expect(observer.takeRecords()).toEqual([])
  expect(frames).toHaveLength(0)
  expect(dark()).toBe(false)
  appearance.colorScheme.set("system")
  expect(dark()).toBe(true)
  expect(frames).toHaveLength(1)
  prefersDark(false)
  expect(dark()).toBe(false)
  expect(frames).toHaveLength(2)
  observer.disconnect()
  stop()
  frame.mockRestore()
})

test("withoutTransitions clears the attribute in the next frame even when the change throws", () => {
  const frames: FrameRequestCallback[] = []
  const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback))
  let during = false
  withoutTransitions(() => {
    during = html.hasAttribute("data-appearance-switching")
  })
  expect(during).toBe(true)
  for (const callback of frames.splice(0)) callback(0)
  expect(html.hasAttribute("data-appearance-switching")).toBe(false)
  expect(() =>
    withoutTransitions(() => {
      throw new Error("refused")
    }),
  ).toThrow("refused")
  for (const callback of frames.splice(0)) callback(0)
  expect(html.hasAttribute("data-appearance-switching")).toBe(false)
  frame.mockRestore()
})

test("the theme turns every transition off under data-appearance-switching, in the base layer", () => {
  const css = readFileSync("registry/styles/theme.css", "utf8")
  const base = css.slice(css.indexOf("@layer base {"))
  expect(base).toMatch(
    /\[data-appearance-switching\],\s*\[data-appearance-switching\] \*,\s*\[data-appearance-switching\] ::before,\s*\[data-appearance-switching\] ::after \{\s*transition: none !important;\s*\}/,
  )
})
