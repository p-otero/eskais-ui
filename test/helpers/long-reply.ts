/** An agent reply with every block a stream splits: headings, reference links, a table, a loose list and code. */
const longReply = Array.from({ length: 6 }, (_, part) =>
  [
    `## Step ${String(part % 3)}`,
    "",
    `Read [the notes][n${String(part)}] and **check** the \`retry\` [path](https://example.com/${String(part)}).`,
    "",
    "| Case | Before | After |",
    "| --- | --- | --- |",
    "| drop | starts over | resumes |",
    "",
    "1. first",
    "2. second",
    "",
    "   still the second",
    "",
    "```ts",
    "const offset = 0",
    "",
    "upload(file, offset)",
    "```",
    "",
    `[n${String(part)}]: https://example.com/notes/${String(part)}`,
    "'The notes'",
    "",
  ].join("\n"),
).join("\n")

export { longReply }
