import { AppSdkSession } from "./app-sdk/session"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkSessionGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Session and app state"
        description="Signing out after inactivity in every tab, typed settings with a screen from their schema, and typed state in the URL."
      />
      <AppSdkDemoLink />
      <AppSdkSession />
    </Article>
  )
}
