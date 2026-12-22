import { isRecord } from "@/lib/narrow"
import type { CopilotPage } from "@/lib/copilot-page"

/** One step a model proposes, named by the words on the page. Without `value` it's a press. */
type CopilotStep = {
  /** The control's label, as the page reading gives it. */
  control: string
  /** The title of the row it is in. */
  row?: string | undefined
  /** The dialog, form or region around it. */
  in?: string | undefined
  /** The value to write: text, a number, `true` or `false`, a date as `YYYY-MM-DD`, or an option's value or words. */
  value?: unknown
  /** The item to choose, for a menu. */
  item?: string | undefined
}

/** What a model answers: steps to propose with a line for the person, or why it has none. */
type CopilotAnswer = {
  steps?: CopilotStep[] | undefined
  /** A line the person reads above the steps, like what the model counted on. */
  says?: string | undefined
  /** Why it proposes nothing, in words for the person. */
  unsure?: string | undefined
}

/** What the copilot asks a model: the person's request and the page as it is, read through the agent bridge. */
type CopilotRequest = { request: string; page: CopilotPage; signal: AbortSignal }

/**
 * Turns a request into steps. It may stream: each answer it yields is the whole answer so far, as a model's partial
 * output is. Nothing it says is trusted: every step is checked against the page before a person sees it.
 */
type ProposeSteps = (
  request: CopilotRequest,
) => CopilotAnswer | PromiseLike<CopilotAnswer> | AsyncIterable<CopilotAnswer>

const placeWords = {
  row: { type: "string", description: "The title of the row the control is in, when the page reading gives one." },
  in: { type: "string", description: "The dialog, form or region the control is in, when the page reading gives one." },
}

/** The JSON Schema of a `CopilotAnswer`, for a model's structured output or a tool's input. */
const copilotAnswerSchema = {
  type: "object",
  properties: {
    steps: {
      type: "array",
      description: "The steps in order. A step with a value writes it; one without presses the control.",
      items: {
        type: "object",
        properties: {
          control: { type: "string", description: "The control's label, exactly as the page reading gives it." },
          ...placeWords,
          value: {
            type: ["string", "number", "boolean"],
            description: "The value to write: text, a number, true or false, a date as YYYY-MM-DD, or an option.",
          },
          item: { type: "string", description: "The item to choose in a menu." },
        },
        required: ["control"],
        additionalProperties: false,
      },
    },
    says: { type: "string", description: "One short line for the person about the plan." },
    unsure: { type: "string", description: "Why there is nothing to propose, when there isn't." },
  },
  additionalProperties: false,
} as const

function textIn(value: unknown) {
  return typeof value === "string" && value.trim() !== "" ? value : undefined
}

function stepIn(value: unknown): CopilotStep[] {
  if (!isRecord(value)) return []
  const control = textIn(value.control)
  if (control === undefined) return []
  const { row, in: scope, item } = value
  return [{ control, row: textIn(row), in: textIn(scope), value: value.value, item: textIn(item) }]
}

/** An answer from JSON a server sent: whatever isn't a step is left out. */
function parseCopilotAnswer(value: unknown): CopilotAnswer {
  if (!isRecord(value)) return {}
  const steps = Array.isArray(value.steps) ? value.steps.flatMap(stepIn) : undefined
  return { steps, says: textIn(value.says), unsure: textIn(value.unsure) }
}

function isStream(value: unknown): value is AsyncIterable<unknown> {
  return isRecord(value) && Symbol.asyncIterator in value
}

/** Every answer `propose` gives, one after another, as answers checked at the boundary. */
async function* answersOf(result: ReturnType<ProposeSteps>): AsyncGenerator<CopilotAnswer> {
  const given: unknown = await result
  if (!isStream(given)) {
    yield parseCopilotAnswer(given)
    return
  }
  for await (const answer of given) yield parseCopilotAnswer(answer)
}

/** The answers of a response with one JSON answer per line, as a server streams a model's partial output. */
async function* readAnswerLines(response: Response): AsyncGenerator<CopilotAnswer> {
  if (!response.ok || !response.body) throw new Error(`${String(response.status)} ${response.statusText}`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let rest = ""
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- a stream is read one chunk after another
    const { done, value } = await reader.read()
    const lines = (rest + decoder.decode(value, { stream: !done })).split("\n")
    rest = lines.pop() ?? ""
    for (const line of lines) if (line.trim() !== "") yield parseCopilotAnswer(JSON.parse(line))
    if (done) break
  }
  if (rest.trim() !== "") yield parseCopilotAnswer(JSON.parse(rest))
}

export { answersOf, copilotAnswerSchema, parseCopilotAnswer, readAnswerLines }
export type { CopilotAnswer, CopilotRequest, CopilotStep, ProposeSteps }
