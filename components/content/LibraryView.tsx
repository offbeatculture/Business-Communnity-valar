import Link from "next/link"
import { Suspense } from "react"
import { createClient } from "@/lib/supabase/server"
import { fetchCategories } from "@/lib/content"
import { fetchCourses } from "@/lib/courses"
import { ContentFilters } from "@/components/content/ContentFilters"
import { PlaylistPlayer } from "@/components/content/PlaylistPlayer"
import { PlayerSkeleton } from "@/components/content/PlayerSkeleton"
import { LibraryGrid, type LibraryEntry } from "@/components/content/LibraryGrid"
import { childrenOf, descendantIds, folderPath, foldersInScope } from "@/lib/folder-tree"
import { ArrowLeft } from "lucide-react"
import type { ContentItem, VideoSummary } from "@/types"

export type LibraryParams = {
  type?: string
  category?: string
  sort?: string
  q?: string
  page?: string
  folder?: string
}

/**
 * "library" is the normal Recordings page; "karma_recode" is the Karma
 * Recode tab. Same look and player — they differ only in which folders they
 * hold. Karma Recode folders never appear in the library, so the two never
 * mix, even for someone who can see both.
 */
export type LibraryScope = "library" | "karma_recode"

type Props = {
  params: LibraryParams
  scope: LibraryScope
}

const SCOPE = {
  library: {
    basePath: "/content",
    eyebrow: "Daily Breathwork",
    title: "Breathwork Library",
    intro: "Open a collection to watch session recordings for your daily wellbeing practice.",
    emptyTitle: "No recordings yet",
  },
  karma_recode: {
    basePath: "/karma-recode",
    eyebrow: "Members only",
    title: "Karma Recode",
    intro: "Your Karma Recode sessions and resources, in one place.",
    emptyTitle: "Karma Recode content is on its way",
  },
} as const

type ContentFolder = {
  id: string
  name: string
  slug: string
  description: string | null
  cover_image_url: string | null
  /** Library ordering. Lower sorts first; negative pins above everything else. */
  sort_order: number
  /** The folder this one sits inside. Null = top level of the library. */
  parent_id: string | null
  created_at: string
  /** Recordings directly in this folder. */
  videoCount: number
  /** Recordings in this folder and every subfolder below it — what the card shows. */
  totalVideoCount: number
  /** Of totalVideoCount, how many are audio items. */
  totalAudioCount: number
  /** Of videoCount, how many are audio items. */
  audioCount: number
  is_karma_recode?: boolean
  is_course?: boolean
}

export async function LibraryView({ params, scope }: Props) {
  const cfg = SCOPE[scope]

  const folderId = params.folder
  const category = params.category
  const sort = params.sort ?? "newest"
  const q = params.q ?? ""

  const [categories, allFolders, courses] = await Promise.all([
    fetchCategories(),
    fetchFolders(),
    // Courses are part of the main library only.
    scope === "library" ? fetchCourses() : Promise.resolve([]),
  ])

  // Only this tab's folders. A Karma Recode folder inside an ordinary one
  // has its parent filtered out, so it shows at the top of the tab.
  // Paid course folders appear in neither tab — only under My Courses.
  const folders = foldersInScope(allFolders, scope)

  const selectedFolder = folderId
    ? folders.find((folder) => folder.id === folderId)
    : null

  // A folder from the other tab simply isn't here.
  const items = selectedFolder
    ? await fetchContent({ folderId: selectedFolder.id, category, sort, q })
    : []

  // Only the folders at this level: the top level on the library home,
  // or the direct subfolders when a folder is open.
  const subfolders = childrenOf(folders, selectedFolder?.id ?? null)

  // Where "back" goes: the parent folder, or the library home from a
  // top-level folder.
  const path = selectedFolder ? folderPath(folders, selectedFolder.id) : []
  const parent = path.length > 1 ? path[path.length - 2] : null
  const backHref = parent ? `${cfg.basePath}?folder=${parent.id}` : cfg.basePath
  const backLabel = parent ? `Back to ${parent.name}` : "Back to folders"

  // A folder that only holds subfolders shows just the grid. A folder with
  // recordings, or an empty one, shows the player (with its empty state).
  const showPlayer = items.length > 0 || subfolders.length === 0

  return (
    <div>
      <div className="mb-6 text-[#4B3A25]">
        <p className="text-sm font-medium text-[#8A6A22]">
          {path.length > 1
            ? path
                .slice(0, -1)
                .map((f) => f.name)
                .join(" › ")
            : cfg.eyebrow}
        </p>

        <h1 className="mb-1 font-serif text-3xl font-semibold text-[#4B3A25]">
          {selectedFolder ? selectedFolder.name : cfg.title}
        </h1>

        <p className="text-sm font-medium leading-6 text-[#6F7358]">
          {selectedFolder
            ? describeFolder(subfolders.length, selectedFolder.videoCount, selectedFolder.audioCount)
            : cfg.intro}
        </p>
      </div>

      <Suspense>
        <ContentFilters categories={categories} />
      </Suspense>

      <div className="mt-6 space-y-10">
        {folderId ? (
          <>
            {!showPlayer && (
              <Link
                href={backHref}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#8A6A22] hover:underline"
              >
                <ArrowLeft className="size-4" />
                {backLabel}
              </Link>
            )}

            {subfolders.length > 0 && (
              <section>
                {showPlayer && <SectionLabel>Folders</SectionLabel>}
                <LibraryGrid entries={buildEntries([], subfolders, cfg.basePath)} />
              </section>
            )}

            {showPlayer && (
              <section>
              {subfolders.length > 0 && <SectionLabel>Sessions</SectionLabel>}
              <Suspense fallback={<PlayerSkeleton />}>
                <PlaylistPlayer
                  title={selectedFolder?.name ?? "Recordings"}
                  items={items as VideoSummary[]}
                  backHref={backHref}
                  backLabel={backLabel}
                  emptyTitle="No recordings in this folder"
                  emptyBody="Once videos are added to this folder from the admin panel, they will play here."
                />
              </Suspense>
              </section>
            )}
          </>
        ) : (
          subfolders.length || courses.length ? (
            <LibraryGrid entries={buildEntries(courses, subfolders, cfg.basePath)} />
          ) : (
            <p className="rounded-2xl border border-dashed border-[#C89B3C]/40 bg-[#F7F0E3]/60 p-10 text-center text-sm font-medium text-[#6F7358]">
              {cfg.emptyTitle}
            </p>
          )
        )}
      </div>
    </div>
  )
}

function describeFolder(folderCount: number, itemCount: number, audioCount: number) {
  const parts: string[] = []
  if (folderCount > 0) {
    parts.push(`${folderCount} folder${folderCount === 1 ? "" : "s"}`)
  }
  const videos = itemCount - audioCount
  if (videos > 0 || (folderCount === 0 && audioCount === 0)) {
    parts.push(`${videos} recording${videos === 1 ? "" : "s"}`)
  }
  if (audioCount > 0) {
    parts.push(`${audioCount} audio${audioCount === 1 ? "" : "s"}`)
  }
  return `${parts.join(" and ")} inside this folder.`
}

async function fetchFolders(): Promise<ContentFolder[]> {
  const supabase = await createClient()

  const columns = "id, name, slug, description, cover_image_url, sort_order, parent_id, created_at"
  const load = (select: string) =>
    supabase
      .from("content_folders")
      .select(select)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .returns<Omit<ContentFolder, "videoCount" | "totalVideoCount" | "audioCount" | "totalAudioCount">[]>()

  let { data: folders, error } = await load(`${columns}, is_karma_recode, is_course`)
  // Before the course-folders migration runs, is_course doesn't exist yet.
  if (error?.message.includes("is_course")) {
    ;({ data: folders, error } = await load(`${columns}, is_karma_recode`))
  }
  // Before the Karma Recode migration runs the column doesn't exist; keep
  // the library working, with nothing marked Karma Recode.
  if (error?.message.includes("is_karma_recode")) {
    ;({ data: folders, error } = await load(columns))
  }

  // Without this the page renders an empty library whether there genuinely are
  // no folders or the query failed — for example because a migration adding a
  // column has not been run yet. Those two look identical to a member and are
  // very different to debug.
  if (error) {
    console.error("[library] Failed to load content folders:", error.message)
  }

  // Only used for the recording count on each card. A folder with no cover of
  // its own shows no image — it never borrows a recording's thumbnail.
  const { data: videos } = await supabase
    .from("video_summaries")
    .select("id, folder_id, audio_path")
    .eq("is_published", true)
    .not("folder_id", "is", null)

  const countMap = new Map<string, number>()
  const audioMap = new Map<string, number>()

  ;((videos ?? []) as { folder_id: string | null; audio_path?: string | null }[]).forEach((video) => {
    if (!video.folder_id) return
    countMap.set(video.folder_id, (countMap.get(video.folder_id) ?? 0) + 1)
    if (video.audio_path) audioMap.set(video.folder_id, (audioMap.get(video.folder_id) ?? 0) + 1)
  })

  const withCounts = (folders ?? []).map((folder) => ({
    ...folder,
    videoCount: countMap.get(folder.id) ?? 0,
    audioCount: audioMap.get(folder.id) ?? 0,
  }))

  // A parent's card counts everything inside it, subfolders included —
  // otherwise a "2026" folder holding twelve months reads "0 videos".
  return withCounts.map((folder) => {
    let total = folder.videoCount
    let audio = folder.audioCount
    for (const id of descendantIds(withCounts, folder.id)) {
      total += countMap.get(id) ?? 0
      audio += audioMap.get(id) ?? 0
    }
    return { ...folder, totalVideoCount: total, totalAudioCount: audio }
  })
}

async function fetchContent(filters: {
  folderId: string
  category?: string
  sort: string
  q: string
}): Promise<ContentItem[]> {
  const supabase = await createClient()
  const { folderId, category, sort, q } = filters

  let query = supabase
    .from("video_summaries")
    .select(`
      *,
      folder:content_folders (
        id,
        name,
        slug
      ),
      resources:video_resources (
        id,
        label,
        sort_order
      )
    `)
    .eq("is_published", true)
    .eq("folder_id", folderId)

  if (category) {
    query = query.eq("category", category)
  }

  if (q) {
    query = query.or(
      `title.ilike.%${q}%,one_line_takeaway.ilike.%${q}%,full_summary.ilike.%${q}%`
    )
  }

  const { data } = await query

  const items = (data ?? []).map((video) => ({
    ...video,
    content_type: "video_summary",
  })) as ContentItem[]

  if (sort === "popular") {
    items.sort((a, b) => (b.view_count ?? 0) - (a.view_count ?? 0))
  } else if (sort === "az") {
    items.sort((a, b) => a.title.localeCompare(b.title))
  } else {
    items.sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
  }

  return items
}

/**
 * Flattens courses and folders into one list of cards.
 *
 * Courses lead because they are curated sequences someone chose to build;
 * the monthly folders follow, newest first, which is the order fetchFolders
 * already returns them in.
 */
function buildEntries(
  courses: Awaited<ReturnType<typeof fetchCourses>>,
  folders: ContentFolder[],
  basePath: string
): LibraryEntry[] {
  const courseEntries: LibraryEntry[] = courses.map((course) => ({
    id: `course-${course.id}`,
    href: `/courses/${course.slug}`,
    title: course.title,
    description: course.description,
    cover: course.thumbnail_url,
    videoCount: course.lessonCount,
    kind: "course",
    sortOrder: course.sort_order,
    createdAt: course.created_at,
  }))

  const folderEntries: LibraryEntry[] = folders.map((folder) => ({
    id: `folder-${folder.id}`,
    href: `${basePath}?folder=${folder.id}`,
    title: folder.name,
    description: folder.description,
    cover: folder.cover_image_url,
    videoCount: folder.totalVideoCount,
    audioCount: folder.totalAudioCount,
    kind: "folder",
    sortOrder: folder.sort_order,
    createdAt: folder.created_at,
  }))

  // Courses and folders share one ordering so a pinned folder can genuinely
  // lead the library. Lower sort_order first, then newest first within a tie.
  return [...courseEntries, ...folderEntries].sort(
    (a, b) =>
      a.sortOrder - b.sortOrder ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-4 flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#8A6A22]">
      {children}
      <span className="h-px flex-1 bg-[#C89B3C]/25" />
    </h2>
  )
}
