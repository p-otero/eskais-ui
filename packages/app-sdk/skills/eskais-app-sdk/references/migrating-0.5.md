# Migrating App SDK to 0.5

0.5 of Eskais UI comes with `@eskais/app-sdk` 0.12.0, the one its blocks pin. The changes that break code are in screens of your own, typed routes and amounts. The components' side is in `migrating-0.5.md` of the `eskais-ui` skill.

1. Commit, then update the package and every `nav-*`, `resource-*`, `form`, `filter-field`, `data-table` and `server-data-table` item together, with `--overwrite`: the blocks of one version don't fit the package of another. `--overwrite` replaces your edits to those files too, so look at `git diff` and put yours back.
2. Run the type check. It finds every row below except a `currency` read through a spread or from plain JavaScript.
3. Run `npx app-sdk check` and `npx app-sdk i18n check`: a catalog of your own for another language needs the new history texts.

| Before                                                            | After                                                                                  |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `<NavScreen nav={nav} lists={{ customers: <CustomersList /> }}>`  | `navItem(customers, { screens: { list: CustomersList } })` and `<NavScreen nav={nav}>` |
| `ResourceRoutes<Id>`, `ResourceScreens<Id>`                       | `ResourceRoutes<T, Id, F>`, `ResourceScreens<T, Id, F>`                                |
| `navPage(nav, { render: (screen) => … })` reads `screen.resource` | `screen.resource` is `undefined` for an item's own page, which has `screen.item`       |
| `navPage(nav, { render: (screen: NextScreen) => … })`             | `(screen: NavPlace) => …`, or no annotation; `resourcePage` keeps `NextScreen`         |
| `import type { DetailSection } from "resource-detail"`            | `RecordSection`, from the same file: `fields`, or `content(row)`                       |
| `fmt.currency(row.total, col.currency)` on a resolved column      | `fmt.currency(row.total, currencyOf(col, row))`: a `currency` may be a function        |
| the same, for a column in minor units                             | `amountText(fmt, col, row.total, row)`, for any of them                                |

A cell of your own that printed an amount reads its currency through `currencyOf`, or the whole text through `amountText`, which also knows `minorUnits`:

```ts
import { amountText, currencyOf, format, type Amount } from "@eskais/app-sdk"

type Order = { total: number; currency: string }

const isOrder = (row: unknown): row is Order => typeof row === "object" && row !== null && "currency" in row

const total: Amount = { currency: (row) => (isOrder(row) ? row.currency : undefined), minorUnits: true }
const fmt = format("es-ES")
const order: Order = { total: 1234, currency: "EUR" }

export const before = fmt.currency(order.total / 100, currencyOf(total, order) ?? "EUR")
export const after = amountText(fmt, total, order.total, order)
```

## Behaviour to check

- A backend that stores whole cents: set `minorUnits: true` on the column or field once, and delete your own `* 100` and `/ 100`.
- A revision with `action`, `message` or `comment` now shows in the history. To keep the timeline as it was, leave them out in `restHistory`'s `map`.
- A transition with an `input` or a `confirm` changes the state once it's saved, and one with an `input` and no `run` saves the input's fields with the state.
- A component in a resource's `routes` for `detail` or `edit` mounts once the record is read and permitted, and gets `row`: drop a read of your own, or let it find the record in the cache.
- Forms load beside the first screen: a test that looks for a form right after rendering `ResourcePage` or pressing New waits for it (`findByRole`).
- `app-sdk check` and `app-sdk openapi` load the app with the Rolldown in Vite 8 or Next.js's compiler. In a project with neither, a module with JSX or an `enum` stops them with the command to run once: `npm install -D rolldown`.
