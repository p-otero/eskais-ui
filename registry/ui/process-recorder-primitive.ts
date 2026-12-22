import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"
import { RunStatus, type PageRun } from "@/lib/page-step-run"
import { parseRequest, planProcess } from "@/lib/process-request"
import { ProcessView, startsHere, type ProcessSession } from "@/lib/process-session"
import { startOfProcess } from "@/lib/recorded-process"

type ProcessRecorderOptions = {
  session: ProcessSession
  run: PageRun
  undo: () => Promise<unknown>
  view: ProcessView
  /** The process being reviewed, prepared or run. */
  process: string | null
  processes: string[]
  /** How many steps the recording has so far. */
  recorded: number
  status: RunStatus
  /** What the run waits for a person to decide. */
  question: string | null
}

const unfinished: readonly RunStatus[] = [RunStatus.running, RunStatus.paused, RunStatus.confirming, RunStatus.stuck]

const processRecorder = definePrimitive({
  name: "process-recorder",
  options: {
    session: "value",
    run: "value",
    undo: "callback",
    view: "string",
    process: "value",
    processes: "list",
    recorded: "number",
    status: "string",
    question: "value",
  },
  state: ({ view, process, processes, recorded, status, question }: ProcessRecorderOptions) => ({
    view,
    process,
    processes,
    recorded,
    status,
    question,
  }),
  sync: ({ view, process, processes, recorded, status, question }) => ({
    view,
    process,
    processes,
    recorded,
    status,
    question,
  }),
  api: (context) => {
    const { options } = context
    const isBusy = () => options().session.get().view === ProcessView.recording || isRunning()
    const isRunning = () => unfinished.includes(options().run.get().status)
    const running = (action: string) => isRunning() || unavailable(action, "isn't available: no process is running")
    const recording = (action: string) =>
      options().session.get().view === ProcessView.recording ||
      unavailable(action, "isn't available: nothing is being recorded")
    return {
      /** Starts to note down what the person does on the page. */
      record() {
        if (isBusy()) return unavailable("record", "isn't available while recording or running")
        options().session.record()
        return true
      },
      /** Ends the recording and shows it to review. */
      finish() {
        recording("finish")
        return options()
          .session.finish()
          .then(() => true)
      },
      /** Ends the recording and keeps nothing. */
      discard() {
        recording("discard")
        options().session.toList()
        return true
      },
      /** Runs a saved process by name: `run("Change price", { rows: ["Oak table"], values: { Price: 95 } })`. */
      run(name: unknown, request?: unknown) {
        const { session } = options()
        if (isBusy()) return unavailable("run", "isn't available while recording or running")
        const process = session.get().processes?.find((each) => each.name === name)
        if (!process) return unavailable("run", `can't find a process called "${String(name)}"`)
        if (!startsHere(process)) {
          return unavailable(
            "run",
            `isn't available: it starts on "${startOfProcess(process)?.title ?? ""}", another screen`,
          )
        }
        const asked = parseRequest(request)
        if (!asked) return unavailable("run", "takes { rows: [row], values: { name: value } }")
        const plan = planProcess(process, asked)
        if ("why" in plan) return unavailable("run", plan.why)
        void session.start(process, plan.laps)
        return true
      },
      pause() {
        running("pause")
        const { run } = options()
        if (run.get().status === RunStatus.paused) return true
        if (run.get().status !== RunStatus.running)
          return unavailable("pause", "isn't available: the run waits for an answer")
        run.pause()
        return true
      },
      resume() {
        running("resume")
        options().run.resume()
        return true
      },
      /** Ends the run after the step it's on. */
      stop() {
        running("stop")
        options().run.stop()
        return true
      },
      /** Puts back what the last run wrote, where that can be done. */
      undo() {
        const { view } = options().session.get()
        if (view !== ProcessView.running || isRunning())
          return unavailable("undo", "isn't available: no run has just ended")
        return options()
          .undo()
          .then(() => true)
      },
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: ({ view, status }) => ({ "data-view": view, "data-status": status }),
    }),
  }),
  agent: { actions: ["record", "finish", "discard", "run", "pause", "resume", "stop", "undo"] },
})

export { processRecorder }
export type { ProcessRecorderOptions }
