import { openPage } from "./browser.mjs"

const resourceMarks = {
  frame: "[data-slot=shell]",
  header: "[data-slot=page-header]",
  data: "[data-slot=board-transfer-card], [data-slot=row-navigation-row]",
}

// Perf: rows that came before the menu's module drew 25 stand-in buttons more, and on a busy machine they did: held
// back, they come last in every load.
const heldRows = "?demo=backoffice&latency=1500"

/** The resource screens whose cold load `budgets.json` holds, each under its `firstScreens` id. */
const firstScreens = [
  { id: "resource-table", query: `${heldRows}#/orders-table` },
  { id: "resource-board", query: `${heldRows}#/orders-board` },
]

// Perf: `probe.js` installs the hook React calls after each commit, so what a commit put on the page is read as it ends.
const observe = (marks) => {
  const state = { commits: 0, at: {}, nodes: 0 }
  globalThis.firstScreen = state
  const hook = globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__
  const { onCommitFiberRoot } = hook
  hook.onCommitFiberRoot = (...commit) => {
    onCommitFiberRoot.apply(hook, commit)
    state.commits += 1
    for (const [name, selector] of Object.entries(marks))
      if (!(name in state.at) && document.querySelector(selector)) state.at[name] = state.commits
  }
  for (const method of ["createElement", "createElementNS"]) {
    const create = Document.prototype[method]
    Document.prototype[method] = function count(...args) {
      state.nodes += 1
      return create.apply(this, args)
    }
  }
}

async function load(browser, url) {
  const { page, context } = await openPage(browser)
  try {
    await page.addInitScript(observe, resourceMarks)
    await page.goto(url)
    await page.waitForFunction(() => globalThis.firstScreen.at.data !== undefined)
    await page.waitForFunction(() => {
      const state = globalThis.firstScreen
      const stands = state.quiet?.commits === state.commits ? state.quiet.frames + 1 : 0
      state.quiet = { commits: state.commits, frames: stands }
      return stands >= 30
    })
    return await page.evaluate(() => globalThis.firstScreen)
  } finally {
    await context.close()
  }
}

/**
 * A resource screen's cold load, without the clock: how many commits after the app's frame its header comes (0 when
 * both come at once), and the nodes the page made until it stands still, the ones thrown away included. The most of
 * three loads.
 */
async function measureFirstScreen(browser, origin, { query }) {
  const runs = []
  for (let run = 0; run < 3; run += 1) runs.push(await load(browser, `${origin}${query}`))
  const most = (read) => Math.max(...runs.map(read))
  return {
    headerCommits: most(({ at }) => at.header - at.frame),
    nodes: most(({ nodes }) => nodes),
  }
}

export { firstScreens, measureFirstScreen }
