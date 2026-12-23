type Photo = { blob: Blob; url: string; width: number; height: number }

export const PhotoProblem = {
  unreadable: "unreadable",
  heic: "heic",
  tooLarge: "too-large",
} as const
export type PhotoProblem = (typeof PhotoProblem)[keyof typeof PhotoProblem]

const photoTypes = ["image/jpeg", "image/png", "image/webp"]
const maxPhotoBytes = 40_000_000
const maxPixels = 100_000_000
// The engine works at 2048 px at most, so a larger copy would only cost memory.
const maxSide = 2048

class PhotoError extends Error {
  override name = "PhotoError"
  readonly problem: PhotoProblem
  constructor(problem: PhotoProblem) {
    super(problem)
    this.problem = problem
  }
}

const isHeic = (file: File) => /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name)

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.addEventListener("load", () => resolve(image))
    image.addEventListener("error", () => reject(new PhotoError("unreadable")))
    image.src = url
  })
}

async function scaledDown(image: HTMLImageElement) {
  const scale = maxSide / Math.max(image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(image.naturalWidth * scale)
  canvas.height = Math.round(image.naturalHeight * scale)
  const context = canvas.getContext("2d")
  if (!context) throw new PhotoError("unreadable")
  context.imageSmoothingQuality = "high"
  context.fillStyle = "white"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const { width, height } = canvas
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92))
  canvas.width = 0
  if (!blob) throw new PhotoError("unreadable")
  return { blob, width, height }
}

async function decoded(file: File, url: string): Promise<Photo> {
  const image = await loadImage(url)
  const { naturalWidth: width, naturalHeight: height } = image
  if (width * height > maxPixels) throw new PhotoError("too-large")
  if (Math.max(width, height) <= maxSide) {
    await image.decode()
    return { blob: file, url, width, height }
  }
  const small = await scaledDown(image)
  return { ...small, url: URL.createObjectURL(small.blob) }
}

/** Reads a chosen photo in the page, scaled down when it is larger than the engine uses. Revoke its `url` after use. */
async function readPhoto(file: File): Promise<Photo> {
  if (file.size > maxPhotoBytes) throw new PhotoError("too-large")
  const url = URL.createObjectURL(file)
  try {
    const photo = await decoded(file, url)
    if (photo.url !== url) URL.revokeObjectURL(url)
    return photo
  } catch (error) {
    URL.revokeObjectURL(url)
    if (isHeic(file)) throw new PhotoError("heic")
    throw error instanceof PhotoError ? error : new PhotoError("unreadable")
  }
}

export { isHeic, photoTypes, PhotoError, readPhoto }
export type { Photo }
