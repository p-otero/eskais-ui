import type { CopilotAnswer, CopilotRequest, CopilotStep } from "@/lib/copilot-answer"
import type { CopilotPage, CopilotRow } from "@/lib/copilot-page"

/** Requests a fake model understands on the catalog, so the demo needs no server. A real app calls its own. */
const catalogExamples = [
  "Raise seating by 5% and pause what's sold out",
  "Prepare a 20% textiles offer that starts next Monday",
  "Cut the Floor lamp to €99 and notify customers",
  "Set the Alma armchair to €150 and its discount to 10%",
]

const offer = "New offer"

function euros({ cells }: CopilotRow) {
  return Number((cells.Price ?? "").replace(/[^\d.]/g, ""))
}

function rowNamed(name: string, { rows }: CopilotPage) {
  return rows.find(({ row }) => row.toLowerCase() === name.toLowerCase())
}

function nextMonday() {
  const day = new Date()
  day.setDate(day.getDate() + ((8 - day.getDay()) % 7 || 7))
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-")
}

function raise(percent: number, page: CopilotPage): CopilotAnswer {
  const seating = page.rows.filter(({ cells }) => cells.Category === "Seating")
  const soldOut = page.rows.filter(({ cells }) => cells.Status === "Sold out")
  return {
    says: `I only count the ${String(page.rows.length)} products on screen.`,
    steps: [
      ...seating.map((row): CopilotStep => ({
        control: `Price, ${row.row}`,
        row: row.row,
        value: Math.round(euros(row) * (100 + percent)) / 100,
      })),
      ...soldOut.map(({ row }): CopilotStep => ({ control: `Status, ${row}`, row, value: "Paused" })),
    ],
  }
}

function prepareOffer(percent: number): CopilotAnswer {
  return {
    steps: [
      { control: offer },
      { control: "Name", in: offer, value: "Textiles week" },
      { control: "Discount (%)", in: offer, value: percent },
      { control: "Category", in: offer, value: "Textiles" },
      { control: "Starts on", in: offer, value: nextMonday() },
      { control: "Create offer", in: offer },
    ],
  }
}

function cutAndNotify(name: string, amount: number, page: CopilotPage): CopilotAnswer {
  const row = rowNamed(name, page)
  if (!row) return { unsure: `I don't see “${name}” on this page of the table.` }
  return {
    steps: [
      { control: `Price, ${row.row}`, row: row.row, value: amount },
      { control: "Notify customers" },
      { control: "Notify customers", in: "Notify 1,284 customers?" },
    ],
  }
}

function setPrice(name: string, amount: number, discount: number, page: CopilotPage): CopilotAnswer {
  const row = rowNamed(name, page)
  if (!row) return { unsure: `I don't see “${name}” on this page of the table.` }
  return {
    steps: [
      { control: `Price, ${row.row}`, row: row.row, value: amount },
      { control: `Discount, ${row.row}`, row: row.row, value: discount },
    ],
  }
}

function setControl(name: string, value: string, { controls }: CopilotPage): CopilotAnswer {
  const control = controls.find(({ control: label }) => label.toLowerCase() === name.toLowerCase())
  if (!control) return { unsure: `I don't see a control called “${name}” on this screen.` }
  const number = Number(value)
  return {
    steps: [
      { control: control.control, row: control.row, in: control.in, value: Number.isNaN(number) ? value : number },
    ],
  }
}

function answer(request: string, page: CopilotPage): CopilotAnswer {
  const words = request.trim().replace(/[.!]+$/, "")
  const raised = /^raise seating by (\d+) ?% and pause what's sold out$/i.exec(words)
  if (raised) return raise(Number(raised[1]), page)
  const offered = /^prepare a (\d+) ?% textiles offer that starts next monday$/i.exec(words)
  if (offered) return prepareOffer(Number(offered[1]))
  const cut = /^cut the (.+) to €?(\d+) and notify customers$/i.exec(words)
  if (cut) return cutAndNotify(cut[1] ?? "", Number(cut[2]), page)
  const priced = /^set the (.+) to €?(\d+) and its discount to (\d+) ?%$/i.exec(words)
  if (priced) return setPrice(priced[1] ?? "", Number(priced[2]), Number(priced[3]), page)
  const set = /^set (.+) to (.+)$/i.exec(words)
  if (set) return setControl(set[1] ?? "", set[2] ?? "", page)
  return {
    unsure: "This demo has no model: it only understands the requests in the list, or “Set <control> to <value>”.",
  }
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener("abort", () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

/** A fake model that streams its answer a step at a time, as a model's partial output arrives. */
async function* proposeOnCatalog({ request, page, signal }: CopilotRequest): AsyncGenerator<CopilotAnswer> {
  const { steps = [], ...rest } = answer(request, page)
  await wait(240, signal)
  for (let count = 1; count <= steps.length; count += 1) {
    yield { ...rest, steps: steps.slice(0, count) }
    // oxlint-disable-next-line no-await-in-loop -- the steps arrive one after another
    await wait(90, signal)
  }
  if (steps.length === 0) yield rest
}

export { catalogExamples, proposeOnCatalog }
