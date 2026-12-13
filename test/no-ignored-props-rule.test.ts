import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-ignored-props-rule-")
const rule = { "eskais/no-ignored-props": "error" }
const flagged = (source: string) => {
  const diagnostics = lint(rule, source)
  return () => diagnostics().map(({ line, message }) => [line, message])
}
const lines = (source: string) => {
  const diagnostics = lint(rule, source)
  return () => diagnostics().map(({ line, message }) => [line, /^`([\w-]+)`/.exec(message)?.[1]])
}

const workspaceWidth = flagged(`import { PageLayout } from "@/components/ui/page-layout"
export const a = <PageLayout variant="workspace" width="full">x</PageLayout>`)
test("flags PageLayout's width under the workspace variant, with how to fix it", () => {
  expect(workspaceWidth()).toEqual([
    [
      2,
      '`width` has no effect with `variant="workspace"`: workspace drops the padding and the width cap. Remove `variant` to get the padded page, or remove `width`.',
    ],
  ])
})

const workspaceForms = lines(`import { PageLayout, PageLayoutVariant } from "@/components/ui/page-layout"
import * as ui from "@/components/ui/page-layout"
import { PageLayout as Page } from "~/ui/page-layout"
export const a = <PageLayout variant={PageLayoutVariant.workspace} width={width}>x</PageLayout>
export const b = <PageLayout variant={"workspace"} width="dense">x</PageLayout>
export const c = <PageLayout variant={\`workspace\`} width="wide">x</PageLayout>
export const d = <ui.PageLayout variant="workspace" width="full">x</ui.PageLayout>
export const e = <Page {...rest} variant="workspace" width="full">x</Page>`)
test("flags a member of the as-const object, a literal in braces, a namespace import, a renamed import after a spread and any width value", () => {
  expect(workspaceForms()).toEqual([
    [4, "width"],
    [5, "width"],
    [6, "width"],
    [7, "width"],
    [8, "width"],
  ])
})

const allowsPageLayout = lines(`import { PageLayout } from "@/components/ui/page-layout"
import { PageLayout as Other } from "some-library"
function Local(props) { return null }
export const ok = (
  <>
    <PageLayout width="full">x</PageLayout>
    <PageLayout variant="default" width="full">x</PageLayout>
    <PageLayout variant="workspace">x</PageLayout>
    <PageLayout variant="workspace" width={undefined}>x</PageLayout>
    <Other variant="workspace" width="full">x</Other>
  </>
)`)
test("allows a width without the workspace variant, workspace without a width and a PageLayout from elsewhere", () => {
  expect(allowsPageLayout()).toEqual([])
})

const spreads = lines(`import { PageLayout } from "@/components/ui/page-layout"
export const a = <PageLayout variant="workspace" {...props} width="full">x</PageLayout>
export const b = <PageLayout {...props} width="full">x</PageLayout>
export const c = <PageLayout width="full" {...props} />`)
test("skips an element whose spread may set the condition's prop", () => {
  expect(spreads()).toEqual([])
})

const expressions = lines(`import { PageLayout } from "@/components/ui/page-layout"
import { Badge } from "@/components/ui/badge"
export const a = <PageLayout variant={wide ? "workspace" : "default"} width="full">x</PageLayout>
export const b = <PageLayout variant={variant} width="full">x</PageLayout>
export const c = <Badge tone={maybeTone} variant="outline">x</Badge>
export const d = <Badge tone="success" variant="outline">x</Badge>`)
test("an expression condition isn't known, so only a written value counts; a variable for a present prop may be undefined", () => {
  expect(expressions()).toEqual([[6, "variant"]])
})

const sweep = lines(`import { Section } from "@/components/ui/section"
import { SidebarBrand, SidebarGroup } from "@/components/ui/sidebar"
import { ServerDataTable } from "@/components/ui/server-data-table"
import { UsageTable } from "@/components/ui/usage"
import { VoiceInput } from "@/components/ui/voice-input"
import { List } from "@/components/ui/list"
import { DataTable } from "@/components/ui/data-table"
import { Select } from "@/components/ui/select"
import { CommandItem } from "@/components/ui/command"
export const flagged = (
  <>
    <Section title="t" surface="none" padding="sm" />
    <SidebarBrand icon={i} title="t" menu={<Items />} href="/" link={{ onFollow }} />
    <ServerDataTable label="l" source={s} columns={c} toolbar={<Bar />} filterUi="chips" />
    <UsageTable columns={[a, b]} usage={u} />
    <VoiceInput variant="bar" elapsed={3} startedAt={t} />
    <VoiceInput startedAt={t} />
    <List aria-label="l" items={items} renderItem={r} onValueChange={(id) => id} sortable />
    <SidebarGroup collapsible>x</SidebarGroup>
    <SidebarGroup label="l" defaultOpen={false}>x</SidebarGroup>
    <DataTable label="l" rows={r} columns={c} total={40} />
    <Select aria-label="Team">x</Select>
    <Select multiple options={o} emptyOption="None" />
    <CommandItem onFollow={go}>x</CommandItem>
  </>
)
export const allowed = (
  <>
    <Section title="t" surface="dashed" padding="sm" />
    <SidebarBrand icon={i} title="t" menu={menu} href="/" />
    <VoiceInput variant="bar" startedAt={t} />
    <List aria-label="l" items={items} renderItem={r} sortable />
    <SidebarGroup label="l" collapsible defaultOpen={false}>x</SidebarGroup>
    <SidebarGroup {...props} collapsible>x</SidebarGroup>
    <DataTable label="l" rows={r} columns={c} manual total={40} />
    <Select aria-label="Team" options={o} />
    <CommandItem href="/a" onFollow={go}>x</CommandItem>
  </>
)`)
test("flags the other documented cases and allows their working forms", () => {
  expect(sweep()).toEqual([
    [12, "padding"],
    [13, "href"],
    [13, "link"],
    [14, "filterUi"],
    [15, "usage"],
    [16, "startedAt"],
    [17, "startedAt"],
    [18, "sortable"],
    [19, "collapsible"],
    [20, "defaultOpen"],
    [21, "total"],
    [22, "aria-label"],
    [23, "emptyOption"],
    [24, "onFollow"],
  ])
})

const own = lint(
  {
    "eskais/no-ignored-props": [
      "error",
      {
        cases: [
          {
            component: "Chart",
            when: { prop: "kind", value: "pie" },
            ignored: ["stacked"],
            message: "`stacked` has no effect on a pie.",
          },
        ],
      },
    ],
  },
  `export const a = <Chart kind="pie" stacked />`,
)
test("takes cases of a project's own components", () => {
  expect(own().map(({ message }) => message)).toEqual(["`stacked` has no effect on a pie."])
})
