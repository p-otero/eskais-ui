import type { PreferencesPlace } from "../preferences/stores.ts"

/** One level's record as a script reads it: the store's place and the item's or cookie's name. */
export type AppearanceScriptLevel = { place: PreferencesPlace; name: string }

/** One `<html>` attribute the script writes: the field it reads, the values it takes and the one it falls back to. */
export type AppearanceScriptField = { field: string; attribute: string; choices: readonly string[]; fallback: string }

// Spec: the same reads and writes as `localPreferences`, `sessionPreferences` and `cookiePreferences` (JSON, the cookie
// URI-encoded), and as the registry's `createAppearance().apply()`, in ES5 so any browser that paints runs it.
const reader =
  'function(p,n){try{var r;if(p==="cookie"){var m=("; "+document.cookie).split("; "+n+"=");if(m.length<2)return null;r=decodeURIComponent(m[1].split(";")[0])}else r=window[p].getItem(n);return r==null?null:JSON.parse(r)}catch(e){return null}}'

const applier =
  'function(read,levels,fields){var h=document.documentElement,found=[];for(var i=0;i<levels.length;i++)found.push(levels[i]?read(levels[i][0],levels[i][1]):null);for(var j=0;j<fields.length;j++){var f=fields[j],v=f[3];for(var k=0;k<found.length;k++){var o=found[k];if(o&&typeof o==="object"&&f[2].indexOf(o[f[0]])>=0){v=o[f[0]];break}}try{if(f[1]==="data-color-scheme"){h.setAttribute(f[1],v);h.classList.toggle("dark",v==="dark"||(v==="system"&&matchMedia("(prefers-color-scheme: dark)").matches))}else if(v==="default")h.removeAttribute(f[1]);else h.setAttribute(f[1],v)}catch(e){}}}'

function literal(value: unknown) {
  // Security: `<` escaped, so a name or value can't close the inline `<script>`.
  return JSON.stringify(value).replaceAll("<", "\\u003c")
}

/** The script that resolves the levels, person first, field by field against its choices, and writes `<html>`. */
export function appearanceScript(
  levels: readonly (AppearanceScriptLevel | undefined)[],
  fields: readonly AppearanceScriptField[],
): string {
  const read = levels.map((level) => (level === undefined ? null : [level.place, level.name]))
  const written = fields.map(({ field, attribute, choices, fallback }) => [field, attribute, choices, fallback])
  return `(${applier})(${reader},${literal(read)},${literal(written)})`
}

/** `'sha256-…'` of `source`, for a CSP `script-src`. */
export async function scriptHash(source: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(source))
  let binary = ""
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte)
  return `'sha256-${btoa(binary)}'`
}
