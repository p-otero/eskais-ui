import { AppSdkActionForms } from "./app-sdk/action-forms"
import { AppSdkForms } from "./app-sdk/forms"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkFormsGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Forms and flows"
        description="Forms bound to actions, conflict alerts, read-only records, drafts that outlive a reload, wizards with guards, features gated by the record's state, and versioned consent."
      />
      <AppSdkDemoLink />
      <AppSdkActionForms />
      <AppSdkForms />
    </Article>
  )
}
