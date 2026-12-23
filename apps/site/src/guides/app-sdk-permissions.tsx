import { AppSdkPermissions } from "./app-sdk/permissions"
import { AppSdkNavigation } from "./app-sdk/navigation"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkPermissionsGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Permissions and navigation"
        description="Who may do what from the permissions the backend sends, one manifest for every way around the app, and the keys that go with it."
      />
      <AppSdkDemoLink />
      <AppSdkPermissions />
      <AppSdkNavigation />
    </Article>
  )
}
