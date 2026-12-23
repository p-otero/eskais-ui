import { A, H2, P, Ul } from "../../docs/prose"

const areas = [
  {
    to: "/docs/app-sdk-data",
    title: "Data and views",
    line: "resources, saved views, feeds, edit conflicts, optimistic updates",
  },
  {
    to: "/docs/app-sdk-actions",
    title: "Actions and errors",
    line: "row, bulk and global actions, error reasons, retries, dialogs",
  },
  {
    to: "/docs/app-sdk-permissions",
    title: "Permissions and navigation",
    line: "permissions from GET /me, pending runs, the nav manifest, shortcuts",
  },
  {
    to: "/docs/app-sdk-forms",
    title: "Forms and flows",
    line: "drafts and their guards, multi-step flows, conditions on a record, consent",
  },
  {
    to: "/docs/app-sdk-files",
    title: "Files",
    line: "uploads, CSV and Excel import, workbook export",
  },
  {
    to: "/docs/app-sdk-async",
    title: "Async and live",
    line: "push sources, server jobs, polling, locks, clocks and cooldowns",
  },
  {
    to: "/docs/app-sdk-session",
    title: "Session and app state",
    line: "idle sign-out, settings, state in the URL",
  },
  {
    to: "/docs/app-sdk-i18n",
    title: "Languages and formatting",
    line: "words, checked translations, dates, money and sizes",
  },
  {
    to: "/docs/app-sdk-adopt",
    title: "Adopting it in an app that works",
    line: "what app-sdk adopt finds, what each step costs, tests that leave the browser",
  },
] as const

export function AppSdkAreas() {
  return (
    <>
      <H2 id="areas">The guide by area</H2>
      <P>
        Each area has its defines and hooks with several short examples. To see them working together, open the{" "}
        <A to="/docs/app-sdk-demo">demo app</A>: a shop&apos;s back office that runs in your browser.
      </P>
      <Ul>
        {areas.map((area) => (
          <li key={area.to}>
            <A to={area.to}>{area.title}</A>: {area.line}.
          </li>
        ))}
      </Ul>
    </>
  )
}

export function AppSdkDemoLink() {
  return (
    <P>
      Every example here is a small, separate scenario. The <A to="/docs/app-sdk-demo">demo app</A> puts them together
      in one back office, and the <A to="/docs/app-sdk">overview</A> starts from the first resource.
    </P>
  )
}
