import { useState, type ComponentProps } from "react"
import { CameraIcon, ImageUpIcon } from "lucide-react"

import { FileInput, FileInputDropzone, FileInputTrigger, type FileRejection } from "@/components/ui/file-input"
import { cn } from "@/lib/utils"

import { isHeic, photoTypes, type PhotoProblem } from "./photo"

const problemText: Record<PhotoProblem, string> = {
  heic: "This browser can't read HEIC photos. Save it as a JPEG and choose that.",
  unreadable: "This file can't be read as a photo. Choose a JPEG, PNG or WebP.",
  "too-large": "This photo is too large. Choose one under 40 MB and 100 megapixels.",
}

type PhotoInputProps = {
  title: string
  description: string
  /** Names the camera's button, which only touch screens show. */
  cameraLabel: string
  camera: NonNullable<ComponentProps<typeof FileInput>["capture"]>
  problem?: PhotoProblem
  onFile: (file: File) => void
  onProblem: (problem: PhotoProblem) => void
  className?: string
}

/** Picks, drops or takes one photo. The file only reaches `onFile`. */
function PhotoInput({
  title,
  description,
  cameraLabel,
  camera,
  problem,
  onFile,
  onProblem,
  className,
}: PhotoInputProps) {
  // Always empty, so the same file can be chosen again after it was removed.
  const [none] = useState<File[]>([])
  const shared = {
    accept: photoTypes,
    value: none,
    onValueChange: ([file]: File[]) => {
      if (file) onFile(file)
    },
    onReject: ([rejection]: readonly FileRejection[]) => {
      if (rejection) onProblem(isHeic(rejection.file) ? "heic" : "unreadable")
    },
  }
  return (
    <div className={cn("flex flex-col gap-items", className)}>
      <FileInput {...shared} className="flex-1">
        <FileInputDropzone className="flex-1" data-invalid={problem ? "" : undefined}>
          <ImageUpIcon aria-hidden className="size-5" />
          <span className="flex flex-col">
            <span className="text-body font-medium text-foreground">{title}</span>
            <span>{description}</span>
          </span>
          <FileInputTrigger aria-label={`Choose a photo: ${title}`}>Choose a photo</FileInputTrigger>
        </FileInputDropzone>
      </FileInput>
      <FileInput {...shared} capture={camera} className="hidden pointer-coarse:flex">
        <FileInputTrigger size="lg">
          <CameraIcon aria-hidden />
          {cameraLabel}
        </FileInputTrigger>
      </FileInput>
      {problem ? (
        <p role="alert" className="text-body-sm text-destructive">
          {problemText[problem]}
        </p>
      ) : null}
    </div>
  )
}

export { PhotoInput }
