import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { extractAgentActions } from "../apps/site/src/lib/extract-agent-actions"
import { docPages } from "../apps/site/src/pages"
import { markdownPath } from "../apps/site/src/paths"
import { robotsTxt } from "../apps/site/src/seo/files"
import { pageHead } from "../apps/site/src/seo/head"
import { htmlToMarkdown } from "../apps/site/src/seo/html-markdown"
import { parseHtml } from "../apps/site/src/seo/html-tree"
import { llmsTxt, markdownOf } from "../apps/site/src/seo/llms"
import { fence, plain } from "../apps/site/src/seo/markdown"
import { llmsIntro } from "../apps/site/src/site"

const origin = "https://ui.eskais.com"
const convert = (html: string) => htmlToMarkdown(parseHtml(html), { origin, markdownOf })
const alternate = (path: string) =>
  pageHead(path).tags.find((tag) => tag.attributes.rel === "alternate" && tag.attributes.type === "text/markdown")
const source = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8")

describe("a page's markup as Markdown", () => {
  it("keeps headings, prose, inline code, emphasis and links, with docs links to their Markdown", () => {
    expect(
      convert(
        `<header><p data-md-skip="">Guides</p><h1>Routing</h1><p>Lead &amp; more.</p></header>` +
          `<h2 id="a">The <!-- -->adapter</h2><p>Use <code>hashRouter()</code> from <a href="/docs/components/url-router/">url-router</a>, ` +
          `<strong>always</strong>, <em>gently</em>, or <a href="/docs/routing/#a">a heading</a> and <a href="https://example.com">out</a>.</p>`,
      ),
    ).toBe(
      "# Routing\n\nLead & more.\n\n## The adapter\n\nUse `hashRouter()` from [url-router](https://ui.eskais.com/docs/components/url-router.md), " +
        "**always**, _gently_, or [a heading](https://ui.eskais.com/docs/routing.md#a) and [out](https://example.com).\n",
    )
  })

  it("writes lists, tables and code blocks, line by line and with their language and file name", () => {
    const markdown = convert(
      `<ul><li>One</li><li>Two <code>x</code><ul><li>Inner</li></ul></li></ul><ol><li>First</li><li>Second</li></ol>` +
        `<table><thead><tr><th>Member</th><th>What</th></tr></thead><tbody><tr><td><code>read()</code></td><td>a | b</td></tr></tbody></table>` +
        `<div data-slot="code-block" data-language="tsx"><div data-slot="code-block-header"><span>demo.tsx</span><button>Copy</button></div>` +
        `<pre><code><span data-slot="code-line"><span data-slot="code-line-number">1</span><span data-slot="code-line-content">const a = 1</span></span>` +
        `<span data-slot="code-line"><span data-slot="code-line-content">\n</span></span>` +
        `<span data-slot="code-line"><span data-slot="code-line-content">a &lt; 2</span></span></code></pre></div>`,
    )
    expect(markdown).toBe(
      [
        "- One\n- Two `x`\n  - Inner",
        "1. First\n2. Second",
        "| Member | What |\n| --- | --- |\n| `read()` | a \\| b |",
        "`demo.tsx`:",
        "```tsx\nconst a = 1\n\na < 2\n```",
      ].join("\n\n") + "\n",
    )
  })

  it("leaves out controls, live previews and hidden or screen-reader-only text", () => {
    expect(
      convert(
        `<p>Kept</p><button>Press</button><div hidden><p>Inactive tab</p></div><p aria-hidden="true">Decor</p>` +
          `<h2 class="sr-only">Example</h2><div data-slot="preview"><p>Live demo</p></div><div role="tablist">Tabs</div>` +
          `<nav><a href="/next/">Next</a></nav><svg><title>Icon</title></svg>`,
      ),
    ).toBe("Kept\n")
  })

  it("reads entities and raw text React writes", () => {
    const tree = parseHtml(`<p title="a &quot;b&quot;">&#x27;x&#39; &lt;y&gt;</p><script>if (a < b) {}</script>`)
    expect(tree.children[0]).toEqual({ tag: "p", attributes: { title: 'a "b"' }, children: ["'x' <y>"] })
    expect(tree.children[1]).toEqual({ tag: "script", attributes: {}, children: ["if (a < b) {}"] })
  })
})

describe("Markdown helpers", () => {
  it("fences code that holds backticks with a longer fence, and turns tags in plain text into code", () => {
    expect(fence("```js\nx\n```", "md")).toBe("````md\n```js\nx\n```\n````")
    expect(plain("A real <button> and </kbd>.")).toBe("A real `<button>` and `</kbd>`.")
  })

  it("puts a page's Markdown beside its folder", () => {
    expect(markdownPath("/docs/components/button")).toBe("/docs/components/button.md")
    expect(markdownOf("/docs/installation/")).toBe("/docs/installation.md")
    expect(markdownOf("/docs/components/")).toBeUndefined()
  })
})

describe("agent actions from primitives", () => {
  it("reads each primitive's name and actions, over one or several lines", () => {
    expect(
      extractAgentActions(`const a = definePrimitive({
  name: "one",
  slots: (slot) => ({ root: slot({ agent: { actions: ["nested"] } }) }),
  agent: { actions: ["submit"], shown: (state) => state.ok },
})
const b = definePrimitive({
  name: "two",
  agent: {
    actions: [
      "next",
      "previous",
    ],
  },
})
const c = definePrimitive({ name: "three", agent: { actions: [], shown: () => false } })`),
    ).toEqual([
      { primitive: "one", actions: ["submit"] },
      { primitive: "two", actions: ["next", "previous"] },
    ])
  })

  it("finds the registry's own", () => {
    expect(extractAgentActions(source("registry/ui/search-field-primitive.ts"))).toEqual([
      { primitive: "search-field", actions: ["submit"] },
    ])
    expect(extractAgentActions(source("registry/ui/resource-primitive.ts"))).toContainEqual(
      expect.objectContaining({ primitive: "resource-view", actions: expect.arrayContaining(["filter", "link"]) }),
    )
  })
})

describe("llms.txt and the Markdown alternates", () => {
  const index = llmsTxt(llmsIntro)

  it("follows llmstxt.org: a title, a summary, then sections of links with a description each", () => {
    expect(index.startsWith("# Eskais UI\n\n> ")).toBe(true)
    for (const page of docPages) {
      expect(index).toMatch(new RegExp(`\\n- \\[[^\\]]+\\]\\(${origin}${markdownPath(page.route)}\\): .{20,}\\n`))
    }
    expect(index).toContain("\n## Optional\n")
    expect(index).toContain(`(${origin}/llms-full.txt)`)
  })

  it("is linked from robots.txt and from each docs page's head", () => {
    expect(robotsTxt()).toContain(`${origin}/llms.txt`)
    expect(alternate("/docs/components/button")?.attributes.href).toBe(`${origin}/docs/components/button.md`)
    expect(alternate("/docs/theming")?.attributes.href).toBe(`${origin}/docs/theming.md`)
    expect(alternate("/")).toBeUndefined()
    expect(alternate("/docs/components")).toBeUndefined()
  })
})
