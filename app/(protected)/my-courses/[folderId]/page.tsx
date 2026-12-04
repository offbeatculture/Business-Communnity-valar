import { notFound } from "next/navigation"
import { Suspense } from "react"
import { createClient } from "@/lib/supabase/server"
import { getMyCourses } from "@/lib/course-access"
import { descendantIds } from "@/lib/folder-tree"
import { PlaylistPlayer } from "@/components/content/PlaylistPlayer"
import { PlayerSkeleton } from "@/components/content/PlayerSkeleton"
import type { VideoWithResources } from "@/types"

export const dynamic = "force-dynamic"

export default async function MyCoursePage({ params }: { params: Promise<{ folderId: string }> }) {
  const { folderId } = await params

  // Only a course this person holds a live grant for. The database enforces
  // the same thing on the videos themselves.
  const course = (await getMyCourses()).find((c) => c.folderId === folderId)
  if (!course) notFound()

  const supabase = await createClient()
  const { data: folders } = await supabase
    .from("content_folders")
    .select("id, name, parent_id, sort_order, created_at")
  const ids = [folderId, ...descendantIds(folders ?? [], folderId)]

  const { data } = await supabase
    .from("video_summaries")
    .select("*, resources:video_resources (id, label, sort_order)")
    .eq("is_published", true)
    .in("folder_id", ids)
    .order("created_at", { ascending: false })

  return (
    <div>
      <div className="mb-6 text-[#4B3A25]">
        <p className="text-sm font-medium text-[#8A6A22]">My Courses</p>
        <h1 className="mb-1 font-serif text-3xl font-semibold">{course.name}</h1>
        <p className="text-sm font-medium leading-6 text-[#6F7358]">
          {course.videoCount} video{course.videoCount === 1 ? "" : "s"} in this course.
        </p>
      </div>

      <Suspense fallback={<PlayerSkeleton />}>
        <PlaylistPlayer
          title={course.name}
          items={(data ?? []) as VideoWithResources[]}
          backHref="/my-courses"
          backLabel="Back to My Courses"
          emptyTitle="No videos in this course yet"
          emptyBody="Videos will appear here as soon as they are added."
        />
      </Suspense>
    </div>
  )
}
