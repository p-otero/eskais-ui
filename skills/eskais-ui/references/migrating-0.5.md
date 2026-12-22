# Migrating to 0.5

0.5 renames nothing outside App SDK: its table is in `migrating-0.5.md` of the `eskais-app-sdk` skill. A few items behave differently, and a test or a stylesheet may rely on how they behaved.

1. Commit, then take the new files: `npx shadcn@4.23.0 add @eskais/<item>… --overwrite`, for every item you have, all at once. `--overwrite` replaces your edits to those files too, so look at `git diff` and put yours back.
2. Run the type check, the tests and the linter with the `lint-rules` item.

| Item                | What changed                                                                                                                | What to do                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `form`              | A field shows its schema's own message before the form's `messages` and the defaults                                        | A form that translated a schema's sentence through `messages`: drop the sentence from the schema or make it a key |
| `form`              | Zod applies a message on the type to the checks after it: `z.number("Not a number").min(60)` reads it for 45                | Give each check its own message                                                                                   |
| `scroll-area`       | An area without a corner leaves `--scroll-area-corner-width` and `--scroll-area-corner-height` unset instead of `0px`       | Give your CSS a fallback: `var(--scroll-area-corner-width, 0px)`                                                  |
| `toast`             | `ToastStack` adds its empty region after the first render                                                                   | A test that looks for the region right after rendering waits for it                                               |
| `resource-combobox` | No longer brings `form` and `react-hook-form`                                                                               | Add `form` yourself if you used it only through this item                                                         |
| `json-viewer`       | 0.5.1: the `jsonViewer` primitive takes the JSON as `value` or `defaultValue` instead of `index`, and opens the first level | `mount(jsonViewer, { defaultValue: value })`; `expandDepth: 0` to open nothing                                    |

Agent action names, `data-slot`s, CSS variables other than the two above, URLs, saved views, drafts and stored settings keep their names and format.
