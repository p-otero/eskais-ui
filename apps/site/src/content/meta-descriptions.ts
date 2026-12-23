/** What search results and link previews say about a component page, by item name: 70 to 160 characters each. */
const metaDescriptions: Record<string, string> = {
  tone: "One status vocabulary for React badges, alerts, pills, meters and toasts: neutral, info, success, warning and destructive, plus violet for categories.",
  "liquid-lens":
    "An SVG displacement filter that refracts menus, popovers and toasts in the liquid glass theme, drawn only where backdrop-filter supports it.",
  appearance:
    "Keep dark mode, theme, palette, density and corner radius in sync on the html element, saved between visits. Dark mode follows the system live.",
  spinner:
    "An accessible React loading spinner sized like an icon. Decorative by default, a status region with a label, and a pulse under reduced motion.",
  button:
    "An accessible React button with variants, async pending and loading states, icon tooltips and a ButtonLink for calls to action that navigate.",
  field:
    "Label, description and validation errors wired to any React form control, and a FieldSet whose legend names a group of controls.",
  input:
    "A React text input with groups, inline addons and a clear button that gives focus back to the field it empties.",
  "password-input":
    "A React password field with a reveal toggle that keeps its name, a tooltip, floating labels and FormField binding.",
  "signature-pad":
    "A React signature pad: draw with a pen, mouse or finger with pressure-aware strokes, or type a name, with undo and PNG or SVG export.",
  "search-field":
    "A React search landmark: Enter runs the search, Escape clears only when there is text, and AI agents get a submit action.",
  "voice-input":
    "A React microphone button or composer bar whose ring or waveform follows your voice in real time, with no render per frame.",
  "inline-edit":
    "Rename text in place in React: press, Enter, F2 or type to edit, Enter or Tab to save, Escape to undo, with validation and an agent rename action.",
  dialog:
    "An accessible React modal dialog: focus trap, Escape and focus restore, close and maximize buttons, and a controller to open it from code.",
  "confirm-dialog":
    "A React alert dialog that runs an async action: pending state, no double submit, inline errors, and a person's approval for agents.",
  "confirm-button":
    "A React button that asks twice: the first press arms it, the second confirms, and a timeout, Escape or blur disarms it.",
  form: "React forms on react-hook-form with Zod, Valibot or any Standard Schema: fields bound by name, server errors mapped and focus on the first error.",
  "form-dialog":
    "A React form in a dialog: scrolling body, sticky footer, no accidental close while pending, a discard prompt and an optional review step.",
  "step-dialog":
    "A multi-step React form on one schema: Next validates the current step, Back keeps values, and a failed submit returns to the step with the error.",
  card: "A React card that renders as a section labelled by its title, with an eyebrow, an action slot, and card, dashed or bare surfaces.",
  section:
    "A titled page block for React: eyebrow, heading level, description, actions and footer, on a card, bare or dashed surface.",
  badge:
    "A React badge with meaning: neutral, info, success, warning or destructive tones, and plain, secondary or outline variants.",
  tabs: "Accessible React tabs with arrow keys, automatic or manual activation, and a list that scrolls with edge fades when its tabs don't fit.",
  collapsible:
    "A React disclosure with aria-expanded, an animated height, a rotating chevron and a controller to open it from code.",
  "scroll-area":
    "Native scrolling with styled scrollbars for React: edge state, follow-to-end, reachable by keyboard when it overflows, and fast under held keys.",
  separator:
    "A horizontal or vertical React separator, announced to screen readers or purely decorative, drawn with theme tokens.",
  avatar: "A React avatar in several sizes: a real image that falls back to initials while it loads or when it fails.",
  skeleton: "A React loading placeholder that stays hidden from screen readers and stops pulsing under reduced motion.",
  "skeleton-of":
    "A React skeleton drawn from the real component: a sample record, its text lines, media and chips, no layout shift and no effects run.",
  empty:
    "Empty states for React pages, panels and inline lists: media, a title, a description and the actions that fill them.",
  states:
    "Loading, error and empty states for React data that never lie: DataState never shows empty while a request is pending or has failed.",
  kbd: "Keyboard keys and key groups for React, rendered as kbd elements in the theme's type and colours.",
  shortcuts:
    "Keyboard shortcuts for React with scopes, sequences like g then i, a cross-platform mod key and hints; plain keys never fire while typing.",
  "shortcuts-dialog":
    "A React dialog on the ? key that lists the keyboard shortcuts available right where the person is, grouped by scope.",
  table:
    "Semantic React table parts with sortable headers, a horizontal scroll area on narrow screens and cells that cut long text with its title.",
  tooltip:
    "An accessible React tooltip on hover and keyboard focus, with an optional shortcut and arrow, and ControlTooltip for icon-only controls.",
  popover:
    "A React popover on a glass-ready surface: focus moves in, Escape and outside presses close it, and focus returns to the trigger.",
  floating:
    "A React container that sticks a toolbar to an edge of its container, with logical sides and safe-area insets.",
  drawer: "A draggable React drawer from any edge: a modal sheet with a focus trap, Escape and focus restore.",
  "dropdown-menu":
    "An accessible React menu button: arrow keys, typeahead, checkbox and radio items, submenus, destructive items and async actions.",
  toast:
    "React toasts in an announced region: a tone icon per type, actions, cancel and timed dismissal, from toast() or your own toaster.",
  select:
    "An accessible React select: items with a check, groups, an optional none choice, or options as data. AI agents choose by label.",
  "native-select":
    "A styled native select for mobile-heavy React forms, with a placeholder, an optional none choice and the same options as Select.",
  combobox:
    "A React combobox: a filtering input with clear and trigger buttons and a popup list, inside a field, that agents choose from by label.",
  autocomplete:
    "A React autocomplete: free text with suggestions that filter as you type, marked matches, async options and floating labels.",
  "segmented-control":
    "A React segmented control: one choice from a row of buttons with a sliding indicator, such as a board and table switch.",
  checkbox:
    "An accessible React checkbox and checkbox group: checked, unchecked and indeterminate, labelled by their field.",
  "checkbox-row":
    "A React checkbox row with a label, description and trailing slot: the whole label toggles it, and a disabled row says why.",
  textarea: "A React textarea that grows with its text, submits with a shortcut and is labelled by its field.",
  "token-input":
    "A React tag input: removable chips with undo, Backspace and arrow keys, and Enter, a comma or a paste to add them.",
  quantity:
    "Honest numbers for React: unknown values show a dash, estimates a tilde with screen reader text, and the source is in the title.",
  "relative-time":
    "Relative times and deadline countdowns for React on Intl: the exact instant in the title, overdue in words, a clock that pauses.",
  "acceptance-list":
    "Pass, fail and unverified criteria with evidence for React, a segmented bar with an accessible summary, and a compact popover.",
  stat: "Summary figures for React dashboards: a label, a value, a hint, a change with its direction in words and an icon chip.",
  "description-list":
    "Terms and details in a React dl: stacked, inline or a grid, with copyable values and a dash for empty ones that screen readers read.",
  sortable:
    "Reorder a React list or grid by drag, keyboard or AI agent: controlled order, multi-item moves, announcements and a sliding transition.",
  board:
    "A generic React kanban board: named, collapsible columns with counts, and cards that move by drag, keyboard and AI agents.",
  "status-pill":
    "A React status pill with shared tones and a dot that pings when the status changes, and a StatusDot with a screen reader label.",
  "dependency-chips":
    "A named row of React chips that truncates long labels, collapses into a +N chip and becomes buttons that agents can press.",
  "agent-task-types":
    "The TypeScript data contract of the agent task components: TaskView, AttemptView, AgentRef, UsageSummary and ThreadRef.",
  "agent-badge":
    "Show an AI agent's provider, model and effort in React, compact or detailed, with a marker when another agent ran the task.",
  "liveness-indicator":
    "A React dot and label for whether an AI agent is still alive, with the time since its last activity and a pulse while it runs.",
  "task-status":
    "React status pills for AI agent tasks, attempts and context modes, with shared tones, labels you can override and the source thread.",
  usage:
    "Token, time and cost usage of an AI agent task in React: a stat for cards and a table, with honest unknown and estimated values.",
  "attempt-timeline":
    "A React timeline of an AI agent task's attempts: status, route, checks, commits, blockers, thread links and usage per attempt.",
  "agent-task-board-core":
    "The non-visual core of the React agent task board: filter, group, sort and summarize tasks, with labels and agent actions.",
  "proposal-actions":
    "Approve and Reject for one AI task proposal in React: async pending, inline errors, confirmation, and rules for what agents may decide.",
  "task-card":
    "A compact React card for an AI agent task: status, active agent, acceptance, attempts, cost, dependencies, blocker and proposal actions.",
  "task-detail-panel":
    "An AI agent task's goal, acceptance, dependencies, pending decision, usage and attempts in a React panel, dialog or drawer.",
  "agent-task-board":
    "A complete React board for AI agent tasks: filters, search, board and table views, details, proposals, and actions agents can run.",
  accordion:
    "An accessible React accordion: triggers in headings, Enter and Space to toggle, and animated panels that follow the density.",
  "hover-card":
    "A React hover card: a link that previews where it goes on hover or keyboard focus, on the popover surface.",
  "context-menu":
    "A React context menu on right-click, long press or Shift+F10 over a focusable area, with the dropdown menu's items.",
  menubar:
    "An accessible React menubar: one tab stop, arrow keys between menus, and the dropdown menu's surface and items.",
  "navigation-menu":
    "A React navigation menu: a named landmark of triggers that disclose panels of links, each on the popover surface.",
  breadcrumb:
    "A React breadcrumb trail: a navigation landmark, an ordered list and aria-current on the page you are on.",
  pagination:
    "Standalone React pagination from a page count or a total, with change details and labels you can override.",
  command:
    "A React command list with search, groups, an empty state and shortcuts, and a palette dialog that can open with Cmd or Ctrl+K.",
  "radio-group":
    "An accessible React radio group: pick one option with the arrow keys, named and described by its field.",
  switch: "An accessible React switch: an on or off setting that sits in a row beside the label of its field.",
  slider: "An accessible React slider for one value or a range, with a formatted value and the name of its field.",
  rating:
    "A React star rating: half stars, averages that fill part of a star, a pointer preview and 44px stars on touch screens.",
  toggle:
    "A React toggle button that stays pressed, in several variants and sizes, with a tooltip when it only shows an icon.",
  "toggle-group":
    "A React toggle group: toggles that share one value or several, with arrow-key focus and a field's name.",
  "otp-input": "A React one-time-code input: one native field shown as slots, with paste and one-time-code autofill.",
  "duration-input":
    "A React duration field in whole seconds: type 1:02:30 or only digits on a numeric keypad, with limits, errors and form support.",
  "number-input": "A React number input: typed, stepped and formatted numbers with step buttons, named by its field.",
  label: "An accessible React label that names any control by its id, including a radio group, a slider or a switch.",
  progress:
    "A React progress bar, determinate or indeterminate, with its label and value and a tone for what it means.",
  meter: "A React meter for a reading within a known range, such as storage used, drawn as a bar or a ring gauge.",
  alert: "A React alert with shared tones, a trailing action slot, long text that wraps and an opt-in live role.",
  calendar:
    "An accessible React calendar: full keyboard support, single, multiple or range selection, several months, limits, locale and time zone.",
  "day-schedule":
    "An accessible React day schedule: time slots by room or person, bookings by start and end, keyboard grid, agent actions and locale times.",
  "event-calendar":
    "A React event calendar: month, week, day and list, drag to move and resize, time zones, crowded hours that stay readable and agents.",
  "recurrence-field":
    "A React recurrence field: repeat rules as people say them, stored as RFC 5545 RRULE and EXDATE, with presets, skipped dates and time zones.",
  "process-recorder":
    "A React task recorder: a person does a task once on the real screen and repeats it on other rows, with pause, stop and undo. No AI.",
  "page-guide":
    "A React product tour that follows what people really do: it moves on with them, does a step for them and resumes another day.",
  "page-copilot":
    "A React copilot that proposes steps on the real screen, checks each against the page, and runs only what the person approves, with undo.",
  "page-assistant":
    "React parts for an in-app assistant: a layer above dialogs, a panel beside the page and rings that follow controls as they scroll.",
  "page-steps":
    "Steps on an app's real controls, found by their words: run them, check each result, ask before destructive ones and undo them.",
  "node-canvas":
    "A React node canvas: nodes and edges as plain data, drag on a grid, connect ports, undo, a minimap, keyboard, screen readers and agents.",
  "zoom-pan":
    "A React zoom and pan view: wheel, pinch and drag around the pointer, keyboard, fit and a glide that stops under reduced motion.",
  "schedule-gantt":
    "A React gantt schedule: tasks by person across days or weeks, drag or keyboard to move and resize, lanes, a today line and agent actions.",
  "date-picker":
    "A React date picker: type a date in the locale's format or pick one or a range from a calendar, with ISO values.",
  "date-input":
    "A React date field typed segment by segment in the locale's order, with ISO values, limits and floating labels.",
  "color-picker":
    "A React colour picker in OKLCH: an area, hue and alpha sliders, a text field for any CSS colour, presets and an eye dropper.",
  "prism-picker":
    "A React hue picker built on optics: white light refracts through a prism you turn, and the wavelength that leaves is the colour.",
  "retro-tv":
    "A React 1980s tube TV whose screen renders any children in phosphor behind curved glass, with scanlines and a power-off animation.",
  "pill-dialog":
    "A React confirm dialog whose answers are glossy 3D capsules, a blue pill that cancels and a red pill that confirms.",
  "led-matrix":
    "A React dot-matrix sign of LEDs behind smoked glass: scrolling or paged messages, a pause toggle and reduced motion support.",
  "neon-sign":
    "A React neon tube sign for a status read at a glance: letters strike with a flicker, glow on the wall and fade under reduced motion.",
  chalkboard:
    "A React chalkboard for notices, lists and menus with prices, hand-written in grainy chalk as real, selectable text.",
  teletext:
    "Teletext pages in React on a 40 by 25 grid: mosaic graphics, flash, Fastext keys, page search and rotating subpages.",
  "live-sky":
    "The sky over a place right now in React: real weather and sunlight over a ray-traced street, drawn with WebGL.",
  "sky-photo":
    "Read a sky photo locally in TypeScript: EXIF, the skyline, clouds, windows, and where the sun stands in the picture.",
  "sun-arc":
    "A React time-of-day picker drawn as the sun's real path over a city, with sunrise, solar noon and sunset, or over your own photo.",
  mixer:
    "A React mixing desk that splits a total between channels: move one fader and the unlocked others follow in proportion.",
  "safe-dial":
    "A React combination dial for a numeric code: turn it, use the arrow keys or type the digits, and each number takes its place.",
  "vinyl-scrubber":
    "A React media timeline shown as a 3D turntable: drag the record to scratch, follow the tonearm and scrub a waveform.",
  "safe-vault":
    "A React safe in 3D that opens with a combination: bolts draw back, the door swings and your content shows on the back wall.",
  "date-time-picker":
    "A React date and time picker: a calendar date and a time of day as one local value, with limits and a time zone suffix.",
  carousel:
    "A React carousel on native scroll snap: Previous and Next, arrow keys, indicators, optional rotation and a page status.",
  resizable:
    "Resizable React panels: named separators that move by pointer or arrow keys, collapse with Enter and save their layout.",
  sidebar:
    "A full-height React app sidebar: a brand, grouped links, the current page marked, an account menu, an icon rail and a drawer on phones.",
  "data-table":
    "A typed React data table: sortable columns, row selection, loading and empty states and pagination that AI agents can drive.",
  "skip-link":
    "A React skip link to the main content that stays hidden until it takes keyboard focus, then floats above the page.",
  "page-layout":
    "A React page column, dense, wide or full width, with gutters, spacing between blocks, a header slot and a workspace variant.",
  "page-header":
    "A React page header: an eyebrow, a title at the level you choose, a description, actions that wrap, a breadcrumb and tabs.",
  "site-header":
    "A floating React header for public sites whose links move into a More panel as it narrows, with dropdowns and a drawer.",
  topbar:
    "A sticky React header for application screens: leading, centre and trailing slots, a brand and a compact centre on phones.",
  "action-bar":
    "A React bottom action bar for phones that stays above the software keyboard, the home indicator and a bottom navigation.",
  "mobile-nav":
    "A React bottom tab bar for phones: up to five links, the current page marked, badges and More for the rest, above the safe area.",
  "filter-bar":
    "A React toolbar of filters with one tab stop and arrow keys, a search field, aligned labels and a reset while filters apply.",
  "page-source":
    "A TypeScript contract for paged data from any backend, with a page controller that debounces search, resets paging and syncs the URL.",
  "filter-schema":
    "Typed filters declared once in TypeScript: inferred values, a canonical AST, serializers and a URL codec that round-trips.",
  "url-router":
    "A router adapter for React blocks that keep state in the URL: hash, history and memory routers, or your own router's API.",
  "url-state":
    "Router-agnostic URL state for React: one adapter over the query string, a hash router's query or memory, and useUrlState.",
  "server-data":
    "React hooks for paged server data on TanStack Query: pages, totals, infinite lists, mutations, patches and a page controller.",
  "server-data-table":
    "A React data table that the server filters, sorts and pages: page numbers or load more, errors with retry, and state in the URL.",
  "server-list":
    "A React list that grows as you scroll a paged source: virtualized rows, keyboard navigation and a visible Load more button.",
  "git-chip": "Inline React chips for Git names in text: a file icon with its path, and a branch icon with its name.",
  "repository-select":
    "A React select for one Git repository out of several, with its path, branch and state: uncommitted, ahead, behind or up to date.",
  "commit-graph":
    "The TypeScript model behind a Git commit graph: merged branches nested under their merge, lanes laid out lazily and message chips.",
  "commit-history":
    "A React Git history with a graph lane, merges that open their branch, inline commit details and 50,000+ virtualized commits.",
  "server-commit-history":
    "A React Git history over a paged source: older commits load as you scroll, and the graph carries on across pages.",
  "git-tree":
    "A repository's files at a commit as a React tree: changes marked by tone, folders first and 100,000 virtualized files.",
  "filter-search":
    "The search box of a React filter schema: it shows text at once and commits after a debounce; Enter commits, Escape clears.",
  "filter-chips":
    "React filters as chips: each opens an editor for its field, with a button to remove it, Add filter for the rest and reset.",
  "filter-panel":
    "Every filter of a schema in one React form, applied together: a side panel on wide screens, a bottom sheet on phones.",
  "filter-field":
    "The React control for one filter schema field: text, options, booleans, number comparisons, dates or remote options.",
  "range-histogram":
    "A React range filter over a histogram: two thumbs, counts that follow the other filters, exact ends typed, screen readers and agents.",
  "resource-page":
    "A React screen for a resource from App SDK: header, scopes with counts, table, list on phones, and create, edit and detail views.",
  "resource-table":
    "A React table for an App SDK resource: server search and filters, saved views, columns, CSV export, row menus and bulk actions.",
  "resource-list":
    "A React card list for an App SDK resource that loads as you scroll, each card from the columns' mobile slots and its status.",
  "resource-summary":
    "The sentence, figures and totals row of an App SDK list in React: what its endpoint answers about every row that matches.",
  "resource-board":
    "A React kanban for an App SDK resource: cards moved by drag or keyboard are saved at once, reverted on failure, within WIP limits.",
  "resource-dashboard":
    "A React dashboard of App SDK metrics: stat tiles with change and target, bar and line charts, each linked to its filtered list.",
  "resource-form":
    "A React form for an App SDK resource: fields from its Zod schema, server errors on their fields, drafts, dialogs and drawers.",
  "resource-action-form":
    "A React form for an App SDK action: its input fields, the server's field errors worded by code, a retry on a partial answer.",
  "resource-record":
    "A React read-only view of an App SDK record: each field formatted as its columns show it, in cards, for roles that can't edit.",
  "resource-flow":
    "A React wizard for an App SDK flow: one step's fields at a time, async guards, skipped steps and progress that resumes.",
  "resource-consent":
    "A React consent checkbox for App SDK: the document linked inside the sentence, a versioned record, and no submit unchecked.",
  "resource-detail":
    "A React record page for an App SDK resource: title, status, actions, properties in description lists, tabs and audit dates.",
  "resource-combobox":
    "A React combobox over an App SDK resource: searched on the server as you type, with chosen records named before they load.",
  "resource-import":
    "A React CSV and Excel import for an App SDK resource: columns paired with fields, rows checked with its schema, batches with progress.",
  "resource-lines":
    "React order lines for an App SDK form: add, remove and reorder from the keyboard, a running total, and each line's server errors.",
  "resource-calendar":
    "A React calendar over an App SDK resource: records by their dates, drag to save new times with their version, repeats and forms.",
  "resource-schedule":
    "A React day schedule over an App SDK resource: a day's bookings by room, and a press on a free slot opens the create form with its times.",
  "resource-thread":
    "A React reply and internal-note thread on an App SDK record: a composer with Reply and Note, Cmd+Enter to send, and the server's errors.",
  "resource-history":
    "A React timeline for an App SDK record: who approved, rejected or changed it, their comment, and the fields of each change.",
  "resource-audit-log":
    "A React audit log for App SDK: who did what, a person or an agent, how it ended, with filters, search and secrets hidden.",
  "resource-upload":
    "A React file field for an App SDK upload: each file sent as it's chosen, with progress, Cancel and Retry, keeping the stored reference.",
  "nav-shell":
    "A React app frame from an App SDK navigation manifest: sidebar groups, favourites, live counts, the palette and the page title.",
  "nav-breadcrumb":
    "A React breadcrumb from an App SDK navigation manifest, with the record's name in place of its id: Customers › Acme › Edit.",
  "nav-screen":
    "A React screen for the current path from an App SDK manifest: list, new, record or edit, for one Next.js catch-all route.",
  "nav-dialogs":
    "Promise-based confirm, alert and prompt dialogs for App SDK apps in React: one at a time, Escape is false, agent-confirmed deletes.",
  "nav-jobs":
    "Background jobs for App SDK apps in React: progress, cancel and download in a popover, toasts when one ends, resumed after a reload.",
  "nav-notifications":
    "An in-app notification inbox for App SDK apps in React: unseen badge, read and archive, snooze, inline actions, toasts once.",
  "nav-idle-timeout":
    "An idle sign-out for App SDK apps in React: one timer, activity shared across tabs, a countdown warning and named holds.",
  "nav-sign-in":
    "A React sign-in page for a backend that owns the session: email checked here, backend field errors on the field, sign-out.",
  "nav-settings":
    "A React settings screen from App SDK fields, each with its own label: optimistic saves that roll back, and agents that set values.",
  "nav-appearance":
    "App SDK appearance settings in React: colour scheme, theme, palette, density and corners, an organisation default and live preview.",
  "nav-appearance-menu":
    "An App SDK appearance menu in React: colours, theme and density as segmented controls that apply at once, no form or DataLayer.",
  "nav-locale":
    "An App SDK language switcher in React: each language named in itself, a switch without a reload, the choice kept in a cookie.",
  "nav-tenant-switcher":
    "A React workspace switcher for App SDK tenants: a menu for a topbar or sidebar, isolated caches on switch, refusals agents read.",
  "server-combobox":
    "A React combobox searched on the server as you type: debounced, aborted when replaced, paged as you scroll, single or multiple.",
  chart:
    "Recharts in React with theme tokens: named figures, popover tooltips, legends and the same data as a table for screen readers.",
  "document-viewer":
    "A React document viewer for PDF, Word, XLSX, XLS and CSV files: virtualized pages and cells, zoom, find, sheet tabs and download.",
  lightbox:
    "A React lightbox for a set of images: previous and next, arrow keys, a counter, captions, actual size and dark variants.",
  "image-cropper":
    "A React image cropper: a selection with eight handles or a round frame, with zoom, rotate and flip, and a cropImage helper.",
  "image-scan":
    "An image under analysis in React: a scan with progress and Cancel, detected regions as buttons over the image, or an error with Retry.",
  "model-viewer":
    "A React 3D model viewer for glTF and GLB: drag, wheel, pinch and keys, views, animation clips, morph weights and a poster.",
  "model-scan":
    "A photo becoming a 3D character in React, from your engine's events. Try it on your own photo, scanned in your browser and never uploaded.",
  attachments:
    "A React strip of image thumbnails and file chips: images open a lightbox, files open their link, and the rest fold into +N.",
  "file-input":
    "A React file input as a drop zone: type, size and count limits, chosen files as chips, and why any were left out.",
  "stage-track":
    "Show where work is in a pipeline such as branch, PR, dev and prod in React, as a track, a single pill or a filter with counts.",
  "list-item":
    "Dense React list rows that also work as cards: leading, title, status, meta and row actions that keyboards and agents reach.",
  tree: "An accessible React tree with guide lines: file explorers, checkable trees, lazy branches, links and a flat list to virtualize.",
  "side-panel":
    "A non-modal React inspector beside a list: Escape closes it and returns focus to the row, and on phones it stacks or opens as a sheet.",
  "markdown-view":
    "Render Markdown to React elements safely: GFM tables and tasks, wikilinks, embeds, highlighted code and frontmatter.",
  "markdown-editor":
    "A React Markdown editor with a live preview on CodeMirror 6: slash menus, wikilinks, tables and text that keeps every byte.",
  "markdown-editor-languages":
    "Every code language CodeMirror knows for the React Markdown editor's fenced blocks, each loaded when a block first names it.",
  link: "A React text link that never relies on colour: variants, external and new-tab handling, router links and press navigation.",
  "prompt-composer":
    "A React chat prompt with @ mentions and / commands as tokens, file attachments, a model picker, a voice slot and Send that turns into Stop.",
  "json-viewer":
    "A React JSON viewer and editor: a virtualized tree with search and copy, edits in place with undo, and a lazy CodeMirror text mode.",
  "code-block":
    "React code blocks with syntax highlighting at 4.5:1: a filename, copy, line numbers, marked lines, wrapping and tabs.",
  morph:
    "A React dialog that grows out of the card that opened it and returns to it: Web Animations, no layout per frame, still under reduced motion.",
  recurrence:
    "RFC 5545 repeat rules in TypeScript with no dependency: RRULE, EXDATE and RDATE, dates across time zones and DST, sentences in any language.",
  diff: "A dependency-free line diff in TypeScript: histogram or Myers, word changes, whitespace options and a Web Worker for long text.",
  ansi: "Parse and strip ANSI escape codes in TypeScript: colours and styles as runs, unsafe sequences dropped, readable in light and dark.",
  "diff-view":
    "The virtualized React diff renderer: unified or split, word changes, syntax colours, keyboard hunks, line ranges and find in page.",
  "text-diff":
    "Compare two strings in React: unified or split, folded unchanged regions, changed words, syntax colours and find in page.",
  "git-diff":
    "Review a Git patch in React: file headers, a tree of changes, unified or split, 500-file patches, line comments and agent actions.",
  hero: "The top of a React landing page: an eyebrow, a title, actions, a copyable install command and an aside for a live demo.",
  "section-heading":
    "The heading of a React page section: eyebrow, large title, description and actions, with the id its section is named by.",
  bento:
    "A React bento grid on container queries: tiles that span columns, fall to one on phones and can be a link as a whole.",
  steps:
    "An ordered list of steps for React: numbered markers, a title, a description and any content, side by side or stacked.",
  "site-footer":
    "A React page footer: brand, description, groups of links as named navigation landmarks, and a bottom line.",
  "docs-layout":
    "A React app shell for documentation: a topbar, a sticky sidebar, breadcrumbs, a table of contents and previous and next links.",
  shell:
    "A whole React application frame from its routes: topbar, sidebar, command palette, bottom bar on phones and skip link.",
  "landing-page":
    "A whole React landing page from blocks, hero, bento, steps and footer, with its content in one object to copy and edit.",
  conversation:
    "A React chat or agent thread that follows new messages, keeps your place when you scroll up and shows a pill for what's new.",
  "activity-log":
    "Who changed what in React, with undo: records control changes from people, agents and the app, and steps through them.",
  "log-viewer":
    "A live React log viewer: virtualized lines, follow the end, filter by source, search, ANSI colours and error steps.",
  terminal:
    "A React terminal on xterm.js in your theme's colours, connected to a PTY over a WebSocket or Electron IPC, ready for agents.",
  inbox:
    "A keyboard-first React inbox: a virtualized list, j and k, a side panel with single-key actions and bulk selection.",
  "master-detail":
    "A React list with a detail pane: side by side or stacked, selection in the URL, j and k, and a detail that collapses or resizes.",
  "dashboard-grid":
    "A React dashboard grid: stats over cards that line up, keep their size from loading to loaded and grow rather than clip.",
  "settings-page":
    "A React settings page: a section navigation that follows your reading, rows for controls, facts and a confirmed danger zone.",
  "auth-page":
    "A React sign-in, registration or recovery page without auth logic: working, error and success states announced as they change.",
  "account-menu":
    "The signed-in user's menu for a React app: avatar, name, email and role, your entries and a sign-out that can ask first.",
  "invitation-panel":
    "Create one-time invitations in React: a link shown once, a live expiry, revoke behind a confirmation and the pending list.",
  "secret-list":
    "Stored secrets such as API keys as React rows: a fingerprint, status, dates, Replace and Delete, and never the value itself.",
  "pairing-code":
    "Pair a device by code in React, as in OAuth device authorization: a grouped code that is spelled out, and a field to type it.",
  "conversation-markdown":
    "Render an agent's Markdown reply in React safely: no remote images, real link destinations, punycode hosts, streamed without flicker.",
  "tool-approval":
    "A React approval for an agent's tool call: exact signed arguments with hidden characters shown, review again on change, no stray presses.",
  "memory-card":
    "A React card for what an AI agent remembers: accept proposals, edit, pause, mark reviewed, and forget with an option to delete conversations.",
  "kill-switch":
    "A React stop button for everything an AI agent does: one press, never a false stopped, says when the order hasn't arrived and retries online.",
  "conversation-list":
    "A React list of agent conversations for phones: running and unread marks, rename in place and delete from a row menu, keyboard and VoiceOver.",
  "visible-text":
    "Show untrusted text in React with bidi overrides, zero-width and look-alike characters drawn as their codes, for approvals and links.",
  "device-approval":
    "Approve or deny a device that asked to pair in React: compare codes, choose what it gets and see the request expire.",
  "timer-bar":
    "A React rest timer by absolute deadline: adjust, pause, resume and skip, right after a hidden tab, finishing exactly once.",
  "set-table":
    "A React table to log sets of numbers on a phone: large cells, steppers, repeat last time, done ticks, and remove with undo.",
  "expiry-countdown":
    "A React countdown until a code or request expires, announced sparingly, paused while hidden, with a callback when it ends.",
  "device-code-prompt":
    "The React step that says go to this address and enter this code: the code, the link, a copy button and a countdown.",
  "connected-account":
    "One linked third-party account as a React card: status, facts, and Connect, Reconnect and Disconnect with pending and errors.",
  "secret-fingerprint":
    "A React display of a stored secret's last characters, read as Ending in 1a2b, that never receives the secret itself.",
  "document-workspace":
    "A React notes or docs workspace: explorer, tabs, breadcrumb, toolbar, outline, save state and quick open, resizable or in drawers.",
}

export { metaDescriptions }
