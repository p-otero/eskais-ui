import { AppSdkAsync } from "./app-sdk/async"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkAsyncGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Async and live"
        description="Changes pushed into the cache, server jobs, polling until a result is final, server locks, shared clocks and cooldowns."
      />
      <AppSdkDemoLink />
      <AppSdkAsync />
    </Article>
  )
}
