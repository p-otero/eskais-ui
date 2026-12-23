// @ts-check
// Spec: plain JavaScript with an extensionless import, so shadcn copies it unchanged into a TypeScript or a JavaScript
// project (`tsx: false`), and the bundler finds the reader as `.ts` or `.js`. A track's beat and map are found here, and its voices heard after.
import { serveBeatReader } from "./dj-booth-reader-service"

serveBeatReader()
