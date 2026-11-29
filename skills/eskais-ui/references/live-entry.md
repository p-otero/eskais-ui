# Logging numbers on a phone: SetTable, TimerBar, DurationInput, MobileActionBar

Four components for a screen used one-handed, like a session being logged as it happens. Each works alone; your app owns the data.

```tsx
<main>
  <SetTable
    label="Bench press sets"
    sets={sets}
    columns={columns}
    createSet={createSet}
    onSetsChange={onSetsChange}
    text={tableText}
  />
  <MobileActionBar label="Session">
    <TimerBar timer={timer} durationMs={90_000} onTimerChange={onTimerChange} label="Rest" text={timerText} />
    <Button onClick={finish}>Finish session</Button>
  </MobileActionBar>
</main>
```

Copy is required `text`, in the page's language; nothing has default words.

## SetTable

- `sets: { id, kind?, values: Record<columnId, number | null>, done, previous? }[]`, `columns: { id, label, unit?, min?, max?, step?, optional?, inputMode?, format? }[]`. `kinds` maps a set's `kind` to a label.
- `onSetsChange(next, { reason, id, cancel })` always gets the full new list. `reason`: `edit`, `done`, `add`, `remove`, `undo`, `repeat`. Set it as it comes; don't merge it with an older list.
- Typed numbers are drafts the table keeps. They go out as `edit` when focus leaves the cell, on Enter, when the page hides and on unmount; done, add, remove, undo and repeat take the draft along in one change. So save in `onSetsChange`, never on blur.
- Keep the sets above anything that unmounts the table: an unmount with a draft calls `onSetsChange` once more.
- A change of yours while someone types keeps their draft; in the same cell the draft wins once committed.
- `optional` columns may be empty in a done set. `step` is for − and +; typed values don't snap to it. `min` and `max` bound both.
- Undo after a removal is inline and lasts until the table's next change. It puts back only that row.

## TimerBar

- `timer` is `{ status: "running", endsAt }`, `{ status: "paused", remainingMs }` or `null`. `startTimer(ms)`, `adjustTimer`, `pauseTimer`, `resumeTimer` and `timerRemaining` in `@/lib/countdown-timer` are pure.
- `onTimerChange(next, { reason, late })`; `next` is `null` for `skip` and `finish`. Set your timer to it. A running timer you persist and don't clear finishes again, `late`, after a reload.
- `finish` fires once per `endsAt` and `id`. Give each of several timers an `id`.
- Nothing runs while the phone is locked or the page is in the background: no sound, vibration, notification or wake lock. `finish` comes when the page shows again, with `late: true`. For an alert on a locked phone use a push notification from your server.

## DurationInput

- `value` is whole seconds or `null`. Digits alone fill from the right (`6230` is 1:02:30, `90` is 1:30); `bareNumber="minutes"` or `"seconds"` reads a bare number as that. `units="ms"` has no hours.
- Text that isn't a duration stays as typed, invalid, with `null`. Values outside `min` and `max` are kept and flagged. `text.invalid`, `text.tooShort(min)` and `text.tooLong(max)` are the messages.
- In a `FormField`, the form's value is the seconds, or the typed text when it isn't a duration, so `z.number().int().nullable()` refuses it.
- Agents: `setValue(90)` in seconds, `setText("1:30")` for text.

## MobileActionBar

- Last in the page: it keeps its own height free there. Fixed on narrow screens, a plain block above them, fixed everywhere with `always`.
- Sits above the software keyboard, the home indicator (`viewport-fit=cover`) and a `MobileNav`. `whileTyping="hide"` takes it out of the way instead.
- When a server renders it with a `MobileNav` outside `Shell`, set `[--mobile-nav-inset:var(--mobile-nav-offset)]` on an ancestor so the first paint is right.
- A field with controls under it can add `scroll-mb-*`: the bar scrolls that much more into view.
- Give its buttons 44px on touch: `pointer-coarse:h-(--control-height-touch)`.

`NumberInputUnit` inside a `NumberInputGroup` shows a unit (kg, km) after the number and describes the field with it.
