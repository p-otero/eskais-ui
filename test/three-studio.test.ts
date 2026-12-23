import { PerspectiveCamera, PMREMGenerator, Scene, WebGLRenderTarget, type WebGLRenderer } from "three"
import { afterEach, describe, expect, it, vi } from "vitest"
import { lightWithStudio } from "@/lib/three-studio"
import { assumeType } from "@/lib/narrow"

// Spec: jsdom has no WebGL; the studio only asks its renderer for the context's name and to compile.
const rendererNamed = (name: string) =>
  assumeType<WebGLRenderer>({
    getContext: () => ({ getExtension: () => null, getParameter: () => name }),
    compile: () => undefined,
  })

const swiftShader = "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)"
const graphicsCard = "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)"

function studioSize(rendererName: string, cubeSize?: number) {
  const made = vi.spyOn(PMREMGenerator.prototype, "fromScene").mockReturnValue(new WebGLRenderTarget())
  lightWithStudio(rendererNamed(rendererName), new Scene(), new PerspectiveCamera(), [], cubeSize)
  return made.mock.lastCall?.[4]
}

describe("lightWithStudio", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("keeps the size it is asked for on a graphics card", () => {
    expect(studioSize(graphicsCard)).toEqual({ size: 256 })
    expect(studioSize(graphicsCard, 128)).toEqual({ size: 128 })
  })

  it("makes a studio of 64 pixels at most without one", () => {
    expect(studioSize(swiftShader)).toEqual({ size: 64 })
    expect(studioSize(swiftShader, 32)).toEqual({ size: 32 })
  })
})
