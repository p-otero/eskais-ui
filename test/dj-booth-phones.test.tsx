import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, test, vi } from "vitest"

import type { DjEngine } from "@/components/ui/dj-booth-engine"
import { useDjBoothPhones } from "@/components/ui/use-dj-booth-phones"
import { PhonesRoute } from "@/components/ui/dj-booth-graph"

function fakeDevices(named: boolean) {
  const devices = [
    { kind: "audiooutput", deviceId: "default", label: named ? "Default" : "" },
    { kind: "audiooutput", deviceId: "usb", label: named ? "USB Audio" : "" },
    { kind: "audioinput", deviceId: "mic", label: "" },
  ]
  const mediaDevices = new EventTarget()
  return Object.assign(mediaDevices, {
    enumerateDevices: vi.fn(() => Promise.resolve(devices)),
    getUserMedia: vi.fn(() => {
      for (const device of devices) device.label ||= device.deviceId.toUpperCase()
      return Promise.resolve({ getTracks: () => [{ stop: vi.fn() }] })
    }),
  })
}

function fakeEngine(fails = false) {
  const route = vi.fn((output: { kind: string }) =>
    fails && output.kind === PhonesRoute.device ? Promise.reject(new Error("no such output")) : Promise.resolve(),
  )
  return { engine: { route } as unknown as DjEngine, route }
}

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLMediaElement.prototype, "setSinkId")
})

describe("the phones' output", () => {
  test("lists the outputs besides the default, and names them after the browser is asked", async () => {
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: fakeDevices(false) })
    Object.defineProperty(HTMLMediaElement.prototype, "setSinkId", {
      value: () => Promise.resolve(),
      configurable: true,
    })
    const { engine } = fakeEngine()
    const { result } = renderHook(() => useDjBoothPhones(engine))

    await waitFor(() => {
      expect(result.current.outputs).toEqual([{ id: "usb", label: "" }])
    })
    expect(result.current.canChoose).toBe(true)
    expect(result.current.named).toBe(false)

    act(() => {
      result.current.find()
    })
    await waitFor(() => {
      expect(result.current.named).toBe(true)
    })
    expect(result.current.outputs).toEqual([{ id: "usb", label: "USB" }])
  })

  test("routes the phones, and falls back to off when an output fails", async () => {
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: fakeDevices(true) })
    const { engine, route } = fakeEngine(true)
    const { result } = renderHook(() => useDjBoothPhones(engine))

    act(() => {
      result.current.choose({ kind: "split" })
    })
    expect(route).toHaveBeenLastCalledWith({ kind: "split" })
    expect(result.current.route).toEqual({ kind: "split" })

    act(() => {
      result.current.choose({ kind: "device", id: "usb" })
    })
    await waitFor(() => {
      expect(result.current.failed).toBe(true)
    })
    expect(result.current.route).toEqual({ kind: PhonesRoute.none })
    expect(route).toHaveBeenLastCalledWith({ kind: PhonesRoute.none })
  })
})
