import Link from "next/link"
import { ArrowRight, Folder, Headphones, Play, Video } from "lucide-react"

/**
 * One grid for everything in the library.
 *
 * Courses and monthly folders are both just "a collection of recordings you
 * open and watch", so they render as the same card and sit in one list rather
 * than under separate headings. A course carries a small COURSE badge so the
 * curated series are still recognisable at a glance.
 */

export type LibraryEntry = {
  id: string
  /** Where the card goes. */
  href: string
  title: string
  description: string | null
  /**
   * The collection's own cover image. Null leaves the tile empty — a folder
   * never borrows a recording's thumbnail, so an unset cover looks unset.
   */
  cover: string | null
  videoCount: number
  /** Of videoCount, how many are audio items. */
  audioCount?: number
  kind: "course" | "folder"
  /** Lower sorts first. */
  sortOrder: number
  createdAt: string
}

/** "14 audios", "6 videos", or "6 videos · 14 audios". */
function countLabel(entry: LibraryEntry) {
  const audios = entry.audioCount ?? 0
  const videos = entry.videoCount - audios
  const parts: string[] = []
  if (videos > 0 || audios === 0) parts.push(`${videos} video${videos === 1 ? "" : "s"}`)
  if (audios > 0) parts.push(`${audios} audio${audios === 1 ? "" : "s"}`)
  return parts.join(" · ")
}

export function LibraryGrid({ entries }: { entries: LibraryEntry[] }) {
  if (entries.length === 0) {
    return (
      <div className="flex min-h-[38vh] flex-col items-center justify-center rounded-3xl border border-dashed border-[#C89B3C]/30 bg-[#F7F0E3]/70 px-6 py-12 text-center text-[#4B3A25]">
        <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-[#C89B3C]/10">
          <Folder className="size-8 text-[#C89B3C]" />
        </div>

        <h3 className="font-serif text-xl font-semibold text-[#4B3A25]">
          Nothing here yet
        </h3>

        <p className="mt-1 max-w-xs text-sm leading-6 text-[#6F7358]">
          Create folders from the admin panel and assign videos to them.
        </p>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-9 sm:grid-cols-2 xl:grid-cols-3">
      {entries.map((entry) => {
        const audioOnly = (entry.audioCount ?? 0) > 0 && entry.audioCount === entry.videoCount
        const CoverIcon = audioOnly ? Headphones : entry.kind === "course" ? Video : Folder
        return (
        <Link key={entry.id} href={entry.href} className="group block">
          <article className="space-y-3">
            <div className="relative aspect-video overflow-hidden rounded-2xl bg-[#F7F0E3] shadow-sm ring-1 ring-[#C89B3C]/15 transition group-hover:shadow-md">
              {entry.cover ? (
                <img
                  src={entry.cover}
                  alt=""
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                />
              ) : (
                // No cover set: a calm branded tile with an icon for what's
                // inside (headphones for audio-only folders).
                <div className="relative flex h-full w-full flex-col items-center justify-center gap-3 overflow-hidden bg-gradient-to-br from-[#1C3A28] via-[#163021] to-[#0F2418] px-6 text-center">
                  <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-[#D4A936]/10" />
                  <div className="pointer-events-none absolute -bottom-12 -left-8 size-36 rounded-full bg-[#D4A936]/5" />
                  <span className="relative flex size-14 items-center justify-center rounded-full bg-[#D4A936]/15 ring-1 ring-[#D4A936]/30">
                    <CoverIcon className="size-6 text-[#E6C463]" />
                  </span>
                  <span className="relative line-clamp-2 font-serif text-lg font-semibold leading-snug text-[#F7ECD7]">
                    {entry.title}
                  </span>
                </div>
              )}

              <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition group-hover:bg-black/15">
                <div className="flex size-12 items-center justify-center rounded-full bg-[#D4A936] text-[#2F271C] opacity-0 shadow-lg transition group-hover:scale-105 group-hover:opacity-100">
                  <Play className="size-5 fill-current" />
                </div>
              </div>

              {entry.kind === "course" && (
                <div className="absolute left-2 top-2 rounded-md bg-[#102719]/85 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#F7ECD7]">
                  Course
                </div>
              )}

              <div className="absolute bottom-2 right-2 rounded-md bg-black/80 px-2 py-1 text-[11px] font-medium text-white">
                {countLabel(entry)}
              </div>
            </div>

            <div>
              <h3 className="line-clamp-2 font-serif text-xl font-bold leading-snug text-[#2F271C] group-hover:text-[#8A6A22]">
                {entry.title}
              </h3>

              {entry.description ? (
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#6F7358]">
                  {entry.description}
                </p>
              ) : (
                <div className="mt-1 flex items-center gap-1.5 text-xs text-[#6F7358]">
                  {audioOnly ? <Headphones className="size-3.5 shrink-0" /> : <Video className="size-3.5 shrink-0" />}
                  <span>{countLabel(entry)}</span>
                </div>
              )}

              <div className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8A6A22]">
                {entry.kind === "course" ? "Start watching" : audioOnly ? "Start listening" : "Open folder"}
                <ArrowRight className="size-3.5" />
              </div>
            </div>
          </article>
        </Link>
        )
      })}
    </div>
  )
}
