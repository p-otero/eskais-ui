import type { Shot } from "@/components/ui/dj-booth-view"

/** A value that eases toward where it's going, critically damped: it never overshoots and settles in `smoothTime`. */
type Damped = { value: number; velocity: number }

function smoothDamp({ value, velocity }: Damped, target: number, smoothTime: number, seconds: number): Damped {
  const omega = 2 / smoothTime
  const x = omega * seconds
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const change = value - target
  const temp = (velocity + omega * change) * seconds
  return { value: target + (change + temp) * decay, velocity: (velocity - omega * temp) * decay }
}

const shotKeys = ["px", "py", "pz", "tx", "ty", "tz", "fov"] as const
type ShotKey = (typeof shotKeys)[number]

const eachKey = <T>(make: (key: ShotKey) => T): Record<ShotKey, T> => ({
  px: make("px"),
  py: make("py"),
  pz: make("pz"),
  tx: make("tx"),
  ty: make("ty"),
  tz: make("tz"),
  fov: make("fov"),
})

const flatten = (shot: Shot): Record<ShotKey, number> => ({
  px: shot.position.x,
  py: shot.position.y,
  pz: shot.position.z,
  tx: shot.target.x,
  ty: shot.target.y,
  tz: shot.target.z,
  fov: shot.fov,
})

const cameraSmoothSeconds = 0.55
const cameraSettled = 0.02

/** A camera that glides from shot to shot with eased starts and stops, and cuts when motion is reduced. */
function createCameraRig(initial: Shot) {
  const start = flatten(initial)
  let state = eachKey((key) => ({ value: start[key], velocity: 0 }))
  let settled = true
  const shot = (): Shot => ({
    position: { x: state.px.value, y: state.py.value, z: state.pz.value },
    target: { x: state.tx.value, y: state.ty.value, z: state.tz.value },
    fov: state.fov.value,
  })
  return {
    shot,
    settled: () => settled,
    step(target: Shot, seconds: number, moving: boolean): Shot {
      const aim = flatten(target)
      if (!moving) {
        state = eachKey((key) => ({ value: aim[key], velocity: 0 }))
        settled = true
        return target
      }
      const next = eachKey((key) => smoothDamp(state[key], aim[key], cameraSmoothSeconds, seconds))
      state = next
      settled = shotKeys.every(
        (key) => Math.abs(next[key].value - aim[key]) < cameraSettled && Math.abs(next[key].velocity) < cameraSettled,
      )
      return shot()
    },
  }
}

/** A tonearm's swing (radians) and how far it's lifted, 0 resting on the record to 1 up. */
type ArmPose = { yaw: number; lift: number }

const armLiftPerSecond = 3.5
const armSwingPerSecond = 1.4
const armTracking = 0.03

/**
 * Moves a tonearm toward `yaw` as a hand does: a small change (the stylus following the groove) at once, a long one
 * lifted first, swung across, then lowered.
 */
function stepArm(pose: ArmPose, yaw: number, seconds: number): ArmPose {
  const apart = yaw - pose.yaw
  if (Math.abs(apart) <= armTracking) return { yaw, lift: Math.max(0, pose.lift - armLiftPerSecond * seconds) }
  if (pose.lift < 1) return { yaw: pose.yaw, lift: Math.min(1, pose.lift + armLiftPerSecond * seconds) }
  const swing = Math.sign(apart) * Math.min(Math.abs(apart), armSwingPerSecond * seconds)
  return { yaw: pose.yaw + swing, lift: 1 }
}

const armAtRest = (pose: ArmPose, yaw: number) => Math.abs(pose.yaw - yaw) <= armTracking && pose.lift === 0

const fadePerSecond = 5

/** An opacity easing toward shown (1) or hidden (0). */
const stepFade = (opacity: number, shown: boolean, seconds: number) =>
  shown ? Math.min(1, opacity + fadePerSecond * seconds) : Math.max(0, opacity - fadePerSecond * seconds)

export { armAtRest, createCameraRig, stepArm, stepFade }
export type { ArmPose, Damped }
