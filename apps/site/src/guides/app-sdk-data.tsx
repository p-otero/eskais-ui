import { AppSdkResources } from "./app-sdk/resources"
import { AppSdkBackends } from "./app-sdk/backends"
import { AppSdkData } from "./app-sdk/data"
import { AppSdkLists } from "./app-sdk/lists"
import { AppSdkQueryGrammar } from "./app-sdk/query-grammar"
import { AppSdkRefresh } from "./app-sdk/refresh"
import { AppSdkValues } from "./app-sdk/workflow"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkDataGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Data and views"
        description="Resources over any service, the views people save, feeds that read page after page, and how two edits or a slow server are settled."
      />
      <AppSdkDemoLink />
      <AppSdkResources />
      <AppSdkValues />
      <AppSdkBackends />
      <AppSdkQueryGrammar />
      <AppSdkLists />
      <AppSdkData />
      <AppSdkRefresh />
    </Article>
  )
}
