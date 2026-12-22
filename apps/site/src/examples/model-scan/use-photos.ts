import { useEffect, useRef, useState } from "react"

import { PhotoError, readPhoto, type Photo, type PhotoProblem } from "./photo"

export const PhotoKind = {
  face: "face",
  body: "body",
} as const
export type PhotoKind = (typeof PhotoKind)[keyof typeof PhotoKind]
type Photos = Partial<Record<PhotoKind, Photo>>

/** The chosen photos, only in this tab's memory: their object URLs are revoked when replaced, removed or left. */
function usePhotos() {
  const [photos, setPhotos] = useState<Photos>({})
  const [problem, setProblem] = useState<{ kind: PhotoKind; problem: PhotoProblem }>()
  const urls = useRef<Partial<Record<PhotoKind, string>>>({})
  const reads = useRef<Record<PhotoKind, number>>({ face: 0, body: 0 })

  useEffect(() => {
    const [held, pending] = [urls.current, reads.current]
    return () => {
      pending.face += 1
      pending.body += 1
      for (const url of Object.values(held)) if (url) URL.revokeObjectURL(url)
    }
  }, [])

  const put = (kind: PhotoKind, photo: Photo | undefined) => {
    const previous = urls.current[kind]
    if (previous) URL.revokeObjectURL(previous)
    urls.current[kind] = photo?.url
    setPhotos((current) => ({ ...current, [kind]: photo }))
    setProblem(undefined)
  }

  const choose = async (kind: PhotoKind, file: File) => {
    reads.current[kind] += 1
    const read = reads.current[kind]
    try {
      const photo = await readPhoto(file)
      if (read === reads.current[kind]) put(kind, photo)
      else URL.revokeObjectURL(photo.url)
    } catch (error) {
      if (read !== reads.current[kind]) return
      setProblem({ kind, problem: error instanceof PhotoError ? error.problem : "unreadable" })
    }
  }

  const remove = (kind: PhotoKind) => {
    reads.current[kind] += 1
    put(kind, undefined)
  }

  const reject = (kind: PhotoKind, reason: PhotoProblem) => setProblem({ kind, problem: reason })

  return { photos, problem, choose, remove, reject }
}

export { usePhotos }
export type { Photos }
