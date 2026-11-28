import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

import { chromium } from "playwright"

const root = resolve(import.meta.dirname, "..")
const read = (path) => readFile(resolve(root, path), "utf8")
const font = async (path) => (await readFile(resolve(root, "node_modules", path))).toString("base64")

const theme = await read("registry/styles/theme.css")
const symbol = await read("apps/site/src/brand/eskais-symbol.svg")
const sans = await font("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")
const mono = await font("@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2")

const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<style>${theme}</style>
<style>
@font-face { font-family: "Geist Variable"; font-weight: 100 900; src: url(data:font/woff2;base64,${sans}) }
@font-face { font-family: "Geist Mono Variable"; font-weight: 100 900; src: url(data:font/woff2;base64,${mono}) }
* { box-sizing: border-box; margin: 0 }
body {
  position: relative;
  overflow: hidden;
  width: 1200px;
  height: 630px;
  padding: 72px;
  color: var(--foreground);
  font-family: "Geist Variable";
  background:
    radial-gradient(760px 520px at 8% -8%, color-mix(in oklch, var(--link-brand) 20%, transparent), transparent),
    radial-gradient(640px 460px at 100% 0%, color-mix(in oklch, var(--violet) 18%, transparent), transparent),
    var(--background);
}
.brand { display: flex; align-items: center; gap: 16px; font-size: 34px; font-weight: 600; letter-spacing: -0.012em }
.brand svg { width: 52px }
h1 { width: 590px; margin-top: 84px; font-size: 62px; line-height: 1.06; font-weight: 650; letter-spacing: -0.03em }
h1 span { color: var(--muted-foreground) }
.address { position: absolute; left: 72px; bottom: 68px; font: 500 25px "Geist Mono Variable"; color: var(--muted-foreground) }
.stack { position: absolute; right: 72px; top: 152px; width: 410px }
.card { border: 1px solid var(--border); border-radius: 30px; background: var(--card); box-shadow: var(--floating-shadow); padding: 30px }
.behind { position: absolute; inset: 0; opacity: 0.7; transform: rotate(4deg) translate(14px, -20px) }
.task { position: relative; display: flex; flex-direction: column; gap: 22px }
.row { display: flex; align-items: center; justify-content: space-between }
.id { font: 500 19px "Geist Mono Variable"; color: var(--muted-foreground) }
.pill { padding: 5px 15px; border: 1px solid var(--warning-border); border-radius: 99px; background: var(--warning-soft); color: var(--warning-soft-foreground); font-size: 18px; font-weight: 500 }
.title { font-size: 27px; line-height: 1.25; font-weight: 600; letter-spacing: -0.012em }
.agent { display: flex; align-items: center; gap: 12px; font-size: 20px; color: var(--muted-foreground) }
.dot { width: 13px; height: 13px; border-radius: 99px; background: var(--success) }
.bar { display: grid; grid-template-columns: 3fr 1fr 1fr; gap: 5px }
.bar i { height: 10px; border-radius: 99px; background: var(--series-positive) }
.bar i + i { background: var(--warning) }
.bar i + i + i { background: var(--muted) }
.actions { display: flex; gap: 12px }
.button { flex: 1; padding: 15px; border: 1px solid var(--input); border-radius: 99px; text-align: center; font-size: 20px; font-weight: 500 }
.primary { border-color: transparent; background: var(--primary); color: var(--primary-foreground) }
</style>
<body>
<div class="brand">${symbol}Eskais UI</div>
<h1>React components people <span>and their agents can operate.</span></h1>
<div class="address">ui.eskais.com</div>
<div class="stack">
  <div class="card behind"></div>
  <div class="card task">
    <div class="row"><span class="id">T-011</span><span class="pill">Proposed</span></div>
    <div class="title">Retry failed webhook deliveries</div>
    <div class="agent"><span class="dot"></span>An agent asks for your approval</div>
    <div class="bar"><i></i><i></i><i></i></div>
    <div class="actions"><span class="button primary">Approve</span><span class="button">Reject</span></div>
  </div>
</div>
</body>
</html>`

const out = resolve(root, "apps", "site", "public", "og.png")
const browser = await chromium.launch({ channel: "chrome" })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.setContent(html)
  await page.evaluate(() => document.fonts.ready)
  await writeFile(out, await page.screenshot())
} finally {
  await browser.close()
}
console.log(`Wrote ${out}`)
