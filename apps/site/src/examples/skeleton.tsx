import { Skeleton, SkeletonLine } from "@/components/ui/skeleton"

export default function SkeletonDemo() {
  return (
    <div className="flex w-full max-w-sm items-center gap-items" aria-busy="true">
      <Skeleton className="size-10 rounded-full" />
      <div className="flex flex-1 flex-col gap-inline">
        <SkeletonLine className="w-3/4" />
        <SkeletonLine className="w-1/2" />
      </div>
    </div>
  )
}
