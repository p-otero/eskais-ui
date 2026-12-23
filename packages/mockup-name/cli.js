#!/usr/bin/env node
process.stderr.write(
  [
    "eskais-mockup: this name on npm is reserved by Eskais UI and holds no CLI.",
    "The Eskais mockup CLI is @eskais/mockup. Install it in your project, then run it:",
    "",
    "  npm install -D -E @eskais/mockup@<version>",
    "  npx eskais-mockup",
    "",
    "<version> is the Eskais UI release you use; `npm view @eskais/mockup version` prints the latest.",
    "See https://ui.eskais.com/docs/mockups/",
    "",
  ].join("\n"),
)
process.exitCode = 1
