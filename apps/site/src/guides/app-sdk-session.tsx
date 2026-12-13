import { AppSdkBackendSession } from "./app-sdk/backend-session"
import { AppSdkSession } from "./app-sdk/session"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkSessionGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Session and app state"
        description="Sign-in and sign-out against a backend that owns the session, signing out after inactivity in every tab, typed settings with a screen from their schema, and typed state in the URL."
      />
      <AppSdkDemoLink />
      <AppSdkBackendSession />
      <AppSdkSession />
    </Article>
  )
}
