# Recording, guiding and running steps on the page

Five items work on the app's real controls: `process-recorder` (a person records a task and repeats it), `page-guide` (a tour that follows the person), `page-copilot` (a model proposes steps and the person approves them), `page-steps` (the engine, no interface) and `page-assistant` (the parts to draw an assistant). Only the copilot uses a model, through a function you write.

## Where they go

Render `ProcessRecorder`, `PageGuide` and `PageCopilot` **once, in the layout**, outside the routed page. A run or a guide ends when its component unmounts, and a full page load ends a run.

```tsx
<ProcessRecorder onNavigate={(href) => router.push(href)} />
<PageGuide guides={guides} onNavigate={(href) => router.push(href)} />
```

- `onNavigate` sends their links through the app's router. Without it the browser loads the page.
- Put `data-assistant-room` on the page's root so its content moves aside while a panel is open on a wide screen.
- `labels` overrides any text; the defaults are English. `storage` and `detection` are read once, when the component mounts.
- Show one of them at a time: they use the same corner.

## Recorder

It records what a person changes and presses, not what a script or an agent does. The person reviews the steps, marks a value as "Ask each time", and chooses whether each run asks for rows.

**Never recorded or stored**: passwords, one-time codes, card numbers, anything inside `data-agent-secret` (the step stays, with no value, and each run asks for it), and anything inside `data-agent-hidden` (no step at all). **Stored**: the names of controls, rows and dialogs, the values typed, and the options of short lists. Mark a field that holds something private with `data-agent-secret` before you ship the recorder.

Processes are kept in the browser by default. For the person's account:

```tsx
const storage: ProcessStorage = {
  list: async () => (await api.processes()).flatMap((saved) => parseProcess(saved) ?? []),
  save: (process) => api.saveProcess(process),
  remove: (id) => api.removeProcess(id),
}
```

`parseProcess` returns `undefined` for anything that isn't a whole process: with a step missing it would do something else. A `save` that throws keeps the review open and shows the message.

## Guide

```tsx
const offer = defineGuide({
  id: "new-offer",
  title: "Create an offer",
  page: { path: "/catalog", title: "Catalog" },
  steps: [
    press("New offer", { say: "Every offer starts here." }),
    fill("Name", { in: "New offer", say: "What customers see.", example: "Spring sale" }),
    put("Category", "textiles", { in: "New offer", text: "Textiles" }),
    press("Save", { in: "New offer", saves: true }),
  ],
})
```

- `press` (a button), `follow` (a link), `openRow`, `fill` (any value; `example` is what "Do it for me" writes, and without one it asks) and `put` (one value).
- Name controls by their visible label. `in` is the dialog, form, region **or tab** around it: a field in a closed tab that isn't mounted is only found when the step names its tab. `row` is its row's title, `page` its screen.
- `saves: true` on a press that should close its dialog: if it stays open, the guide says which fields are wrong.
- Start one from your own button with `active`, `onActiveChange` and `list={false}`.
- Keep `id`s: progress is saved by guide id and step.
- `guideFromProcess(process)` turns a recording into a guide; pair it with the recorder's `onGuide`.

## Copilot

`PageCopilot` asks in words what to change on the screen and shows a model's answer as steps on the real controls. Nothing runs until the person applies the plan.

```tsx
const propose: ProposeSteps = async function* ({ request, page, signal }) {
  const response = await fetch("/api/copilot", { method: "POST", body: JSON.stringify({ request, page }), signal })
  yield* readAnswerLines(response)
}

<PageCopilot propose={propose} examples={["Pause what's sold out"]} onSave={keep} onNavigate={(href) => router.push(href)} />
```

- `propose({ request, page, signal })` is the only tie to a model. It returns a `CopilotAnswer` (`{ steps: [{ control, row, in, value, item }], says, unsure }`), a promise of one, or an async iterable while it streams, each the whole answer so far. Honour `signal`: Cancel aborts it.
- `page` is the screen read through the agent bridge: controls with their value and what they take (`takes`, `options`), buttons, links and menus (`presses`, with `confirm` on destructive ones) and table rows by column heading. Send it to the model as it is.
- **Keep the model's key on the server.** The route asks for structured output with `copilotAnswerSchema` (AI SDK: `streamObject({ schema: jsonSchema(copilotAnswerSchema) })`) and streams one JSON answer per line for `readAnswerLines`, or returns one for `parseCopilotAnswer`. The system prompt asks it to use only the page's controls, named as the page names them, and to say in `unsure` why it proposes nothing.
- Every step is checked against the page before it shows. One that names no control, asks a control for what it can't do, or gives a value it can't take is shown with why and never runs. A step inside a dialog that isn't open yet waits for the button that opens it.
- Applied steps run through `createRun`: a destructive step waits for the person, the app can refuse any change, and the undo puts back only what nobody changed since.
- `onSave({ name, steps })` gets what ran; `newProcess(steps, name)` and the recorder's `storage.save` keep it as a process to repeat or turn into a guide.
- Agents drive it as a person does: `agent.act({ steps: [{ ref: "Copilot", action: "ask", args: ["Pause what's sold out"] }, { ref: "Copilot", action: "apply" }] })`. Steps are named by their number from 1 (`drop`, `restore`, `correct`, `insist`).
- In a test, `propose` is a plain function that returns steps: no model.

## Steps of your own

`createRun()` runs a list of steps, like a copilot's proposal, with a check, a pause, a refusal and an undo for each:

```tsx
const run = createRun()
run.subscribe(render)
await run.start([{ name: "Oak table", steps }])
if (run.get().status === RunStatus.confirming) run.answer(RunAnswer.yes)
await undoRun(run.get())
```

In React, `usePageRun()` gives the same as state, with `PageRunQuestion` for what it asks and `PageRunMark` for the ring on the control it's using.

## Destructive steps

A control with `data-agent-confirm`, a destructive button or a destructive menu item always waits for the person: in every run, in every row, and also when only the recording knows it was destructive. An agent that answers in their place needs the app's approval, as for any `data-agent-confirm`. An undo writes back values; it can't take back what a press saved, sent or deleted, and the recorder lists those steps before it runs.

## Limits, to tell people honestly

- Controls are found by their words. A release can move one; if it **renames** one, the run stops and says it can't find it.
- Two controls with the same name in the same place are never guessed between: name them apart.
- Writes reach the app with the source `agent`. An app that cancels agents' changes refuses these runs too, with its reason.
- `ControlMarks` draws up to four rings above the page. Past four, each mark is its control's own outline, so 100 marks cost nothing while people scroll, type and hover, but a scroller around a control can clip that outline.
- Only UI SDK controls, native buttons and links: a canvas, a custom widget with no role, or content in an iframe is out of reach.
- A run works on the screen it's on, with the rows that are loaded. It isn't a job on the server.

## Testing

Testing Library's events aren't trusted, so a test passes `detection={{ byPerson: () => true, pressedByPerson: () => true }}`. An agent's step is `agent.act({ steps: [{ ref: "My processes", action: "run", args: ["Change price", { rows: ["Oak table"], values: { Price: "95" } }] }] })`.
