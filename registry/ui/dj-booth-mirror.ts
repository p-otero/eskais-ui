import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  PerspectiveCamera,
  Vector3,
  WebGLRenderTarget,
  type Scene,
  type WebGLRenderer,
} from "three"

import { mirroredLayer } from "@/components/ui/dj-booth-turntable"
import { recordTop } from "@/components/ui/dj-booth-view"
import type { MirrorUniforms } from "@/components/ui/dj-booth-vinyl"

const toTexture = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)

type ArmMirror = {
  uniforms: MirrorUniforms
  setSize: (width: number, height: number) => void
  render: (renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) => void
  dispose: () => void
}

/** What both records mirror from above them (the arms, their bases and the spindles), drawn once a frame at half size. */
function createArmMirror(): ArmMirror {
  const picture = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
  })
  const matrix = new Matrix4()
  const below = new PerspectiveCamera()
  below.layers.set(mirroredLayer)
  const eye = new Vector3()
  const aim = new Vector3()
  return {
    uniforms: { mirrorMap: { value: picture.texture }, mirrorMatrix: { value: matrix } },
    setSize(width, height) {
      picture.setSize(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)))
    },
    render(renderer, scene, camera) {
      camera.updateMatrixWorld()
      eye.setFromMatrixPosition(camera.matrixWorld)
      camera.getWorldDirection(aim).add(eye)
      below.position.set(eye.x, 2 * recordTop - eye.y, eye.z)
      below.up.set(0, -1, 0)
      below.lookAt(aim.x, 2 * recordTop - aim.y, aim.z)
      below.updateMatrixWorld()
      below.projectionMatrix.copy(camera.projectionMatrix)
      below.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
      matrix.copy(toTexture).multiply(below.projectionMatrix).multiply(below.matrixWorldInverse)
      const target = renderer.getRenderTarget()
      const update = renderer.shadowMap.needsUpdate
      renderer.shadowMap.needsUpdate = false
      renderer.setRenderTarget(picture)
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      renderer.render(scene, below)
      renderer.setRenderTarget(target)
      renderer.shadowMap.needsUpdate = update
    },
    dispose() {
      picture.dispose()
    },
  }
}

export { createArmMirror }
export type { ArmMirror }
