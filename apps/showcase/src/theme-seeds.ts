import type { Seeds } from "./theme-snippet"

// Workaround: the build minifies oklch(0.5 0.2 262) to oklch(50% .2 262); write it back the way the theme does.
const plainOklch = (color: string) =>
  color
    .replace(/oklch\(\s*([\d.]+)%/, (_, lightness: string) => `oklch(${Number(lightness) / 100}`)
    .replaceAll(/(?<![\d.])\.(\d)/g, "0.$1")

function readSeeds(): Seeds {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string) => style.getPropertyValue(name).trim()
  return {
    brand: plainOklch(read("--brand")),
    linkBrand: plainOklch(read("--link-brand")),
    neutralHue: Number(read("--neutral-hue")) || 0,
    neutralChroma: Number(read("--neutral-chroma")) || 0,
    radius: Number.parseFloat(read("--radius")) || 0,
  }
}

export { readSeeds }
