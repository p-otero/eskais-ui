import { AppSdkFiles } from "./app-sdk/files"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkFilesGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Files"
        description="Uploads with progress over any storage, CSV and Excel import with a preview, and exports in the reader's language."
      />
      <AppSdkDemoLink />
      <AppSdkFiles />
    </Article>
  )
}
