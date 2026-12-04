import Link from "next/link"
import { BookOpen, Clock, PlayCircle } from "lucide-react"
import { getMyCourses } from "@/lib/course-access"

export const dynamic = "force-dynamic"
export const metadata = { title: "My Courses" }

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })

export default async function MyCoursesPage() {
  const courses = await getMyCourses()

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 text-[#4B3A25]">
        <p className="text-sm font-medium text-[#8A6A22]">Your purchases</p>
        <h1 className="mb-1 font-serif text-3xl font-semibold">My Courses</h1>
        <p className="text-sm font-medium leading-6 text-[#6F7358]">
          The courses you&apos;ve bought. Open one to start watching.
        </p>
      </div>

      {courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#C89B3C]/40 bg-[#F7F0E3]/60 p-10 text-center text-sm font-medium text-[#6F7358]">
          <BookOpen className="mx-auto mb-3 size-6 text-[#8A6A22]" />
          You don&apos;t have any courses yet. If you&apos;ve bought one and can&apos;t see it, please contact support.
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c) => (
            <Link
              key={c.folderId}
              href={`/my-courses/${c.folderId}`}
              className="group overflow-hidden rounded-2xl border border-[#C89B3C]/30 bg-[#F7F0E3] shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="relative aspect-video bg-[#123F25]">
                {c.coverImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.coverImageUrl} alt="" className="size-full object-cover" />
                ) : (
                  <div className="flex size-full items-center justify-center">
                    <PlayCircle className="size-10 text-[#C89B3C]" />
                  </div>
                )}
              </div>
              <div className="space-y-2 p-4">
                <h2 className="font-serif text-lg font-semibold leading-snug text-[#4B3A25] group-hover:text-[#8A6A22]">
                  {c.name}
                </h2>
                <p className="text-sm text-[#6F7358]">
                  {c.videoCount} video{c.videoCount === 1 ? "" : "s"}
                </p>
                <p className="flex items-center gap-1.5 text-xs text-[#8A6A22]">
                  <Clock className="size-3.5" />
                  {c.expiresAt ? `Access until ${fmt(c.expiresAt)}` : "Lifetime access"}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
