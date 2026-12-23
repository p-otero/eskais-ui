import {
  CanvasTexture,
  Color,
  NoColorSpace,
  DirectionalLight,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector3,
  WebGLRenderer,
  type IUniform,
  type WebGLRenderTarget,
} from "three"

import { bakeShade } from "@/components/ui/dj-booth-bake"
import { lightMeter, mixerDesk, ringFor, setLit, MasterMeter } from "@/components/ui/dj-booth-desk"
import { isPlaying, isTurning, leanedShot, leanSettled, type Lean } from "@/components/ui/dj-booth-lean"
import { materials } from "@/components/ui/dj-booth-materials"
import { createArmMirror } from "@/components/ui/dj-booth-mirror"
import { armAtRest, createCameraRig, stepArm, stepFade, type ArmPose } from "@/components/ui/dj-booth-motion"
import { createPace, thriftyRatio, type Thrift } from "@/components/ui/dj-booth-pace"
import { tableTop } from "@/components/ui/dj-booth-props"
import { buildRoom } from "@/components/ui/dj-booth-room"
import { lightOf, lightSamples, roomEnvironment } from "@/components/ui/dj-booth-room-light"
import { BoothRoom, type BoothSetup } from "@/components/ui/dj-booth-room-wall"
import { deck, strobeAt, type TurntableParts } from "@/components/ui/dj-booth-turntable"
import {
  armYaw,
  bandIds,
  crossfaderX,
  deckIds,
  faderZ,
  knobIds,
  knobTurn,
  pitchZ,
  shotFor,
  ShotKind,
  type BoothControl,
  type BoothView,
  type DeckId,
  type Shot,
} from "@/components/ui/dj-booth-view"
import { grooveTexture, turnRim } from "@/components/ui/dj-booth-vinyl"
import { createFilm, developDirectly } from "@/lib/three-film"
import {
  disposeAll,
  isSoftwareRenderer,
  lightWith,
  prepareScene,
  stagePixelRatio,
  type StageSize,
} from "@/lib/three-studio"
import { isBitmap, type Surface } from "@/lib/three-textures"

type BoothImage = Surface | ImageBitmap

/** What the scene draws besides the controls: whether the records turn and the camera glides on their own. */
type BoothFrame = {
  view: BoothView
  moving: boolean
  /** How far the camera leans with the mouse, as a head does. */
  lean: Lean
}

type BoothScene = {
  software: boolean
  prepare: () => Promise<void>
  setSize: (size: StageSize) => void
  /**
   * The mixer's printed faceplate, or a deck's record label (`label-a`, `label-b`), drawn upside down on the page; or
   * the marks on the room's back wall (`room-marks`).
   */
  setImage: (name: string, image: BoothImage) => void
  /** Whether the faceplate has come, without which the mixer would draw blank, and the wall's marks when some are due. */
  ready: () => boolean
  /** Whether the camera, an arm or a ring is still on its way, so the next frame differs. */
  settling: () => boolean
  /** How much it leaves out to keep its pace on this GPU: 0 nothing, 4 the most. */
  thrift: () => Thrift
  render: (frame: BoothFrame) => void
  dispose: () => void
}

const ringPulsePerSecond = 1.7
const armLiftRadians = 0.07
const longestStepSeconds = 0.1
// Perf: without a GPU a frame takes hundreds of milliseconds, most of them per pixel; it glides as far as the time asks.
const softwarePixelRatio = 0.5
const softwareStepSeconds = 1
const studio: BoothSetup = { room: BoothRoom.none, marks: false }
const exposureOf = { none: 0.95, tiles: 1.2 }
const apertures: Record<ShotKind, number> = { [ShotKind.dj]: 0.2, [ShotKind.top]: 0.12, [ShotKind.closeUp]: 0.5 }
const shutterSeconds = 1 / 90

const slotOf = (uniform: IUniform) => ({
  get map() {
    const current: unknown = uniform.value
    return current instanceof Texture ? current : null
  },
  set map(next: unknown) {
    uniform.value = next
  },
})

function overhead(scene: Scene, color: Color) {
  const key = new DirectionalLight(color, 1)
  key.position.set(-34, 150, 52)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.left = -76
  key.shadow.camera.right = 76
  key.shadow.camera.top = 46
  key.shadow.camera.bottom = -46
  key.shadow.camera.near = 60
  key.shadow.camera.far = 240
  key.shadow.radius = 9
  key.shadow.bias = -0.0006
  scene.add(key)
  return key
}

/**
 * The booth (two turntables and a two-channel mixer on a table) in a dark studio, or in the room `setup` names, drawn
 * into `canvas`.
 */
function createBoothScene(canvas: Surface, size: StageSize, setup: BoothSetup = studio): BoothScene {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" })
  const software = isSoftwareRenderer(renderer)
  const light = lightOf[setup.room]
  const exposure = exposureOf[setup.room]
  const film = software ? null : createFilm(renderer, { exposure })
  if (!film) developDirectly(renderer, exposure)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.shadowMap.autoUpdate = false

  const scene = new Scene()
  const mirror = createArmMirror()
  const m = materials(light, mirror.uniforms)
  if (software) m.detail.value = 0.4
  const decks = { a: deck(m, "a"), b: deck(m, "b") } satisfies Record<DeckId, TurntableParts>
  const desk = mixerDesk(m)
  scene.add(tableTop(m), decks.a.group, decks.b.group, desk.group)
  const key = overhead(scene, new Color(1, 0.96, 0.9))
  key.intensity = setup.room === BoothRoom.tiles ? 1.5 : 1.3
  const room = setup.room === BoothRoom.tiles ? buildRoom(m.wearMap) : null
  if (room) scene.add(room.group)
  let marked = !room || !setup.marks

  const camera = new PerspectiveCamera(34, 1, 1, 1000)
  let aspect = 1
  const rig = createCameraRig(shotFor({ kind: ShotKind.dj }, aspect))
  const arms: Record<DeckId, ArmPose> = { a: { yaw: armYaw(null), lift: 0 }, b: { yaw: armYaw(null), lift: 0 } }
  let renderedAt = Number.NaN
  let settling = false
  let animated = false
  const focused = new Vector3()
  const place = (shot: Shot) => {
    camera.position.set(shot.position.x, shot.position.y, shot.position.z)
    camera.fov = shot.fov
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    focused.set(shot.target.x, shot.target.y, shot.target.z)
    camera.lookAt(focused)
  }
  place(rig.shot())

  const cubeSize = software ? 128 : 512
  film?.setSize(Math.max(1, size.width), Math.max(1, size.height), 1)
  film?.aim()
  const environment = lightWith(renderer, scene, camera, cubeSize, () => roomEnvironment(renderer, light, cubeSize))
  let shade: WebGLRenderTarget | null = null
  const images = new Set<string>()
  const slots: Record<string, { map: unknown }> = {
    faceplate: m.faceplate,
    "deck-print": m.deckPrint,
    "grooves-a": slotOf(m.records.a.vinyl.uniforms.grooveMap),
    "grooves-b": slotOf(m.records.b.vinyl.uniforms.grooveMap),
    "label-a": slotOf(m.records.a.label.paper),
    "label-b": slotOf(m.records.b.label.paper),
  }
  let pose = ""

  const ring = (control: BoothControl) => {
    const found = desk.rings.get(control)
    if (found) return found
    const made = ringFor(m, control, { a: decks.a.group, b: decks.b.group }, desk.group)
    desk.rings.set(control, made)
    return made
  }

  let sized = size
  const pace = createPace()
  const setSize = (next: StageSize) => {
    const { width, height, pixelRatio } = next
    sized = next
    const ratio = software ? softwarePixelRatio : thriftyRatio(pace.thrift(), stagePixelRatio(software, pixelRatio))
    renderer.setPixelRatio(ratio)
    renderer.setSize(Math.max(1, width), Math.max(1, height), false)
    film?.setSize(Math.max(1, width), Math.max(1, height), ratio)
    mirror.setSize(Math.max(1, width) * ratio, Math.max(1, height) * ratio)
    aspect = width > 0 && height > 0 ? width / height : 1
    pose = ""
  }
  const spare = () => {
    const thrift = pace.thrift()
    film?.setThrift(thrift)
    m.detail.value = thrift > 1 ? 0.4 : 1
    setSize(sized)
  }
  setSize(size)

  return {
    software,
    async prepare() {
      const prepared = () => prepareScene(renderer, scene, camera)
      await (film ? film.prepare(camera, prepared) : prepared())
      shade = bakeShade(
        renderer,
        scene,
        lightSamples(software ? 24 : 120, setup.room === BoothRoom.tiles),
        software ? { width: 512, depthSize: 512 } : { width: 1536, depthSize: 1024 },
      )
      m.shadeMap.value = shade.texture
      m.shaded.value = 1
    },
    setSize(next) {
      pace.reset()
      setSize(next)
    },
    ready: () => images.has("faceplate") && marked,
    settling: () => settling,
    thrift: pace.thrift,
    setImage(name, image) {
      if (name === "room-marks") {
        room?.setMarks(image)
        marked = true
        return
      }
      const texture = isBitmap(image) ? new Texture(image) : new CanvasTexture(image)
      texture.flipY = false
      texture.colorSpace = SRGBColorSpace
      texture.anisotropy = 16
      texture.needsUpdate = true
      if (name.startsWith("grooves-")) {
        texture.colorSpace = NoColorSpace
        grooveTexture(texture)
      }
      const slot = slots[name]
      const previous: unknown = slot?.map
      if (!slot) return
      slot.map = texture
      if (previous instanceof Texture) {
        if (isBitmap(previous.image)) previous.image.close()
        previous.dispose()
      }
      images.add(name)
    },
    render({ view, moving, lean }) {
      const now = performance.timeOrigin + performance.now()
      const seconds = Number.isNaN(renderedAt)
        ? longestStepSeconds
        : Math.min(software ? softwareStepSeconds : longestStepSeconds, (now - renderedAt) / 1000)
      renderedAt = now
      if (!software && moving && pace.frame(now, animated)) spare()
      const shot = rig.step(shotFor(view.camera, aspect), seconds, moving)
      place(moving ? leanedShot(shot, lean, now, isPlaying(view)) : shot)
      let still = rig.settled() && leanSettled(lean, now)

      for (const id of deckIds) {
        const shownDeck = view.decks[id]
        const parts = decks[id]
        const elapsed = moving ? Math.max(0, now - shownDeck.at) / 1000 : 0
        const { platter } = shownDeck
        parts.record.rotation.y = -(shownDeck.turn + shownDeck.speed * elapsed)
        const { vinyl, rim } = m.records[id]
        vinyl.uniforms.turning.value = moving ? shownDeck.speed * shutterSeconds : 0
        turnRim(rim, platter.turn + platter.speed * elapsed, moving ? platter.speed : 0, now / 1000, strobeAt)
        const yaw = armYaw(shownDeck.groove)
        arms[id] = moving ? stepArm(arms[id], yaw, seconds) : { yaw, lift: 0 }
        still &&= armAtRest(arms[id], yaw)
        parts.arm.rotation.y = arms[id].yaw
        parts.arm.rotation.x = -arms[id].lift * armLiftRadians
        parts.pitch.position.z = pitchZ(shownDeck.pitch)
        const channel = view.channels[id]
        for (const knobId of knobIds) {
          const turned = desk.knobs.get(`${id}.${knobId}`)
          if (turned) turned.rotation.y = -knobTurn(channel[knobId])
        }
        for (const band of bandIds) setLit(desk.kills.get(`${id}.kill.${band}`), m.kill, channel.kill[band])
        setLit(desk.cues.get(id), m.cue, channel.cue)
        const fader = desk.faders.get(id)
        if (fader) fader.position.z = faderZ(channel.fader)
        lightMeter(desk.meters.get(id), channel.level)
      }
      for (const [control, value] of [
        ["master", view.master],
        ["cueMix", view.cueMix],
        ["phones", view.phones],
      ] as const) {
        const turned = desk.knobs.get(control)
        if (turned) turned.rotation.y = -knobTurn(value)
      }
      desk.crossfader.position.x = crossfaderX(view.crossfader)
      lightMeter(desk.meters.get(MasterMeter.left), view.masterLevel[0])
      lightMeter(desk.meters.get(MasterMeter.right), view.masterLevel[1])

      const touched = new Set(view.touched)
      for (const control of touched) ring(control)
      const pulse = moving ? 0.75 + 0.25 * Math.sin((now / 1000) * ringPulsePerSecond * Math.PI * 2) : 1
      for (const [control, found] of desk.rings) {
        const shown = touched.has(control)
        found.opacity = moving ? stepFade(found.opacity, shown, seconds) : shown ? 1 : 0
        found.mesh.visible = found.opacity > 0
        found.material.opacity = found.opacity * pulse
        still &&= found.opacity === (shown ? 1 : 0)
      }
      settling = !still || (!software && moving && pace.reading())
      animated = settling || isTurning(view) || view.touched.length > 0

      const nextPose = JSON.stringify([
        deckIds.map((id) => [
          Math.round(arms[id].yaw * 200),
          Math.round(arms[id].lift * 20),
          Math.round(view.decks[id].pitch * 50),
        ]),
        deckIds.map((id) => [
          knobIds.map((knobId) => Math.round(view.channels[id][knobId] * 40)),
          Math.round(view.channels[id].fader * 40),
        ]),
        Math.round(view.crossfader * 40),
        Math.round(aspect * 100),
      ])
      if (nextPose !== pose) {
        pose = nextPose
        renderer.shadowMap.needsUpdate = true
      }
      if (!software) mirror.render(renderer, scene, camera)
      if (film)
        film.render(scene, camera, {
          focus: focused.distanceTo(camera.position),
          aperture: apertures[view.camera.kind],
        })
      else renderer.render(scene, camera)
    },
    dispose() {
      disposeAll(scene)
      for (const lit of [m.led.signal, m.led.hot, m.led.peak, m.cue, m.kill]) {
        lit.on.dispose()
        lit.off.dispose()
      }
      m.ring.dispose()
      for (const found of desk.rings.values()) found.material.dispose()
      environment.dispose()
      shade?.dispose()
      mirror.dispose()
      film?.dispose()
      renderer.dispose()
    },
  }
}

export { createBoothScene }
export type { BoothFrame, BoothImage, BoothScene }
