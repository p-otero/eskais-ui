import { AppSdkActions } from "./app-sdk/actions"
import { AppSdkErrors } from "./app-sdk/errors"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkActionsGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Actions and errors"
        description="What people and agents do to records, how each failure is classified and worded, and the dialogs that ask first."
      />
      <AppSdkDemoLink />
      <AppSdkActions />
      <AppSdkErrors />
    </Article>
  )
}
