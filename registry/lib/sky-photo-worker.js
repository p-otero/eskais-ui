// @ts-check
// Spec: plain JavaScript with an extensionless import, so shadcn copies it unchanged into a TypeScript or a JavaScript
// project (`tsx: false`), and the bundler finds the reader as `.ts` or `.js`. A photo is read here, off the main thread.
import { serveSkyPhotoReader } from "./sky-photo-reader"

serveSkyPhotoReader()
