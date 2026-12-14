export const assetExtensions = [
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".webp",
  ".avif",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
]

export const stylesheet = /\.(?:css|scss|sass|less|styl)$/u

// Spec: Vite defines `import.meta.env` in the sources it serves; Node has none, and reading a key of it would throw.
export const viteEnv = JSON.stringify({ BASE_URL: "/", DEV: true, MODE: "development", PROD: false, SSR: true })
