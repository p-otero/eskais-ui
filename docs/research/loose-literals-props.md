# Loose literals in component props

`p-otero/no-loose-semantic-literals` wants every closed set of strings to come from an exported `as const` object. Phase 1 (`chore/loose-literals`) did that for `registry/lib`, the primitives, `registry/rules`, `packages/mockup` and `tooling`, which now run the rule. This note is about what is left: the components in `registry/ui` and `registry/blocks`, whose unions are public props. It asks one question before phase 3 starts: do the props that `cva` derives get an object too?

## How the rule decides

- It collects every string inside an `export const X = { … } as const` initializer, across the `roots` of the file's options, into one pool of values.
- It reports a union of two or more strings, a string in an `===`/`!==` comparison whose value is in the pool, and a literal type whose value is in the pool (a prop typed `size?: "sm"`, a key in `Pick`, `Omit`, `Record`, `Extract`).
- It doesn't see an object exported through a list (`const Tone = …; export { Tone }`): `Tone`'s values aren't in the pool today, so nothing makes `tone === "success"` use it. Phase 3 has to declare `Tone` as `export const Tone` for the rule to enforce it.
- So adding an object has a cost beyond its file: every literal with one of its values, in every file that pools it, starts to fail. A `ButtonSize` with `sm` and `icon` makes `size="sm"` in a type, and `size === "icon"` anywhere in `registry`, an error.

Each area pools what it can import (`registry` for registry code; `registry` and App SDK for the apps and tests). With one pool over the whole repo, registry code would fail on App SDK's values (`"none"`, `"key"`, `"page"`) that it can only fix by copying App SDK's sets, which the brief forbids.

## What is left

Errors the rule reports today with the area pools, files of `feat/app-sdk-0.13` and `feat/json-editor` left out:

| Area                  | Errors | Of them                                                                                                   |
| --------------------- | -----: | --------------------------------------------------------------------------------------------------------- |
| `registry/ui`, blocks |   1159 | 415 comparisons, 331 `typeof` operands, 242 literal types, 102 unions, 69 keys in `Pick`/`Omit`/`Record`… |
| `apps/*`              |    207 | mostly demo state and component props (`"photo"`, `"default"`, `"ready"`)                                 |
| `test`                |    164 | assertions on component state (`state === "listening"`, `kind === "pair"`)                                |

Files the other two branches change hold 109 more in components, 13 in apps and 31 in tests, plus 10 in `action-refusal.ts`.

## Option A: an object for every prop, cva variants included

Each `cva` variant set gets an exported object in the variants file, and the cva config keys come from it.

Before (`button-variants.ts`, `button.tsx`):

```ts
const buttonVariants = cva("…", {
  variants: {
    size: { sm: "h-control-sm px-control-x", default: "h-control px-control-x", lg: "…", icon: "size-control" },
  },
})

type ButtonProps =
  | (ButtonBaseProps & { size?: Exclude<ButtonVariants["size"], "icon">; "aria-label"?: string })
  | (ButtonBaseProps & { size: "icon"; "aria-label": string })
```

After:

```ts
export const ButtonSize = { sm: "sm", default: "default", lg: "lg", icon: "icon" } as const
export type ButtonSize = (typeof ButtonSize)[keyof typeof ButtonSize]

const buttonVariants = cva("…", {
  variants: {
    size: {
      [ButtonSize.sm]: "h-control-sm px-control-x",
      [ButtonSize.default]: "h-control px-control-x",
      [ButtonSize.lg]: "…",
      [ButtonSize.icon]: "size-control",
    } satisfies Record<ButtonSize, string>,
  },
})

type ButtonProps =
  | (ButtonBaseProps & { size?: Exclude<ButtonSize, typeof ButtonSize.icon>; "aria-label"?: string })
  | (ButtonBaseProps & { size: typeof ButtonSize.icon; "aria-label": string })
```

`<Button size="icon">` still compiles: the prop takes the same strings. What changes is every file that compares or types a variant: `size === "icon"` in `Toggle`, `DialogClose`, the icon-button lint tests and the demos becomes `size === ButtonSize.icon`, with an import of `button-variants`.

The 29 cva sets in `registry/ui` hold 39 values. Six are the tones, which reuse `Tone`; `default`, `sm`, `md`, `lg`, `none`, `page`, `inline`… repeat across components with different meanings, so each component gets its own object (`ButtonSize`, `BadgeVariant`, `EmptyStateLayout`…).

Simulated by adding the 29 objects: components go from 1159 errors to 1340, apps from 207 to 212, tests from 164 to 172.

## Option B: leave cva-derived props, fix the hand-written unions and comparisons

Props typed from `VariantProps<typeof xVariants>` stay as cva derives them; no object for the cva sets, so their values stay out of the pool and `size="icon"` stays legal. Every union written by hand becomes an object, as in phase 1.

Before (`stat-delta.tsx`):

```ts
type StatDeltaDirection = "up" | "down" | "flat"

const icons = { up: ArrowUpRightIcon, down: ArrowDownRightIcon, flat: MinusIcon }
```

After:

```ts
export const StatDeltaDirection = { up: "up", down: "down", flat: "flat" } as const
export type StatDeltaDirection = (typeof StatDeltaDirection)[keyof typeof StatDeltaDirection]

const icons = { up: ArrowUpRightIcon, down: ArrowDownRightIcon, flat: MinusIcon } satisfies Record<
  StatDeltaDirection,
  LucideIcon
>
```

The 102 unions (`SidebarDensity`, `PageWidth`, `RatingSize`, `StageState`, `FloatingSide`…) and the comparisons and literal types that use them are the work: 1159 errors in components, 207 in apps and 164 in tests, with no cascade from cva. About 45 literals in components (`"none"`, `"page"`, `"md"`, `"grid"`) share a value with a cva set and with an unrelated object already in the pool; they get an object of their own concept either way.

The rule can't tell that a cva-derived prop is a closed set, so under B a new hand-written union over the same values would pass review only by convention.

## What a consumer who already copied a file sees

- A union that becomes an object keeps its name as a type and takes the same strings, so their code that passes `variant="outline"` or imports `type PageWidth` compiles as before. The new value export is additive.
- Items now import constants from each other and from four new `registry:lib` items (`change-reason`, `orientation`, `object-fit`, `sort-direction`), which `shadcn add` installs as dependencies. A consumer who updates one item and declines to overwrite an older copy of a file it imports gets a compile error: `Module "@/components/ui/button-variants" has no exported member "ButtonSize"`. Option A creates many more of these edges (every file that names a variant imports its object); Option B mostly keeps them inside one component's files.
- `utils` now depends on `narrow` (`cnState` checks `isFunction(className)`), so every project that adds any item gets `lib/narrow.ts`. A project whose `lib/utils.ts` is shadcn's own and declines the overwrite is unaffected until it updates.
- `ImageScanFit` is now `ObjectFit` from `@/lib/object-fit` under the same type name.
- Nothing changes in behaviour, markup, `data-*` attributes or agent actions.

## Error counts each option leaves

Phase 3 ends at zero in both: the rule runs on every area. The difference is the size of the change and what stays unchecked.

|                          | Components | Apps | Tests | Unchecked afterwards                                    |
| ------------------------ | ---------: | ---: | ----: | ------------------------------------------------------- |
| A: objects for cva too   |       1340 |  212 |   172 | nothing                                                 |
| B: hand-written only     |       1159 |  207 |   164 | the 29 cva sets (39 values), by convention              |
| B, with a rule exemption |        759 |  200 |   147 | as B; `typeof` operands and utility-type keys left free |

The last row is for a rule change, not ours to make: 331 of the component errors are `typeof x === "function"` and 69 are property keys in `Pick`/`Omit`, which name a language or an object shape rather than a set the app owns. Phase 1 met them with `isString`/`isFunction` guards on a `ValueType` object (now in `narrow`, the mockup's `narrow`, the rules' `eskais-guards.js` and App SDK) and with explicit object types. A guard can't stand in for `typeof` on a global that may not exist (`typeof IntersectionObserver`, `typeof matchMedia`): reading the bare name throws in an environment without it, so those stay `typeof X === ValueType.function`.

## Recommendation

Option B. It does what the rule is for (one named source per set the components own) for the 102 sets written by hand, keeps the props consumers pass unchanged, and doesn't turn every `size="icon"` across the registry, apps and tests into an import of a variants module. The cva sets are already closed and named once, in the cva config, which TypeScript derives the prop from; a second object for them adds cross-file imports without a second source to keep in step.

Two follow-ups whatever the choice: declare `Tone` (and any other list-exported set) as `export const` so the rule enforces it, and ask for the `typeof` and utility-key exemptions in the rule, which would cut a third of what is left.
