import { AppSdkForms } from "./app-sdk/forms"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkFormsGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Forms and flows"
        description="Drafts that outlive a reload, wizards with guards, features gated by the record's state, and versioned consent."
      />
      <AppSdkDemoLink />
      <AppSdkForms />
    </Article>
  )
}
