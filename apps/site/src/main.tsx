import { StrictMode } from "react"
import { createRoot, hydrateRoot } from "react-dom/client"

import { App } from "./app"
import { appearance, themeEditor } from "./appearance"
import { routeModules } from "./preload"
import { routeFromPathname, startAt } from "./router"
import "./index.css"

const root = document.getElementById("root")
if (!root) throw new Error("Missing #root element")

const prerendered = root.dataset.route
const route = prerendered ?? routeFromPathname(location.pathname)
startAt(route)

appearance.apply()
themeEditor.apply()

const app = (
  <StrictMode>
    <App />
  </StrictMode>
)

// Perf: the prerendered page stays on screen while its code loads; a boundary hydrated before its code would be thrown
// away by the first update above it.
if (prerendered === undefined) createRoot(root).render(app)
else void Promise.allSettled([routeModules(route)]).then(() => hydrateRoot(root, app))
