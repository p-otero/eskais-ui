import type { Context2D } from "@/lib/three-textures"

function grilleHoles(context: Context2D, size: number) {
  context.fillStyle = "#fff"
  context.fillRect(0, 0, size, size)
  context.fillStyle = "#000"
  for (let y = 4; y < size; y += 8) {
    for (let x = (y / 8) % 2 ? 8 : 4; x < size; x += 8) {
      context.beginPath()
      context.arc(x, y, 2.3, 0, Math.PI * 2)
      context.fill()
    }
  }
}

export { grilleHoles }
