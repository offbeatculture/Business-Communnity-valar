import "server-only"

// Karma Recode bootcamps — sync from the Ops Playbook sheet.
//
// The ops team keeps the bootcamp recordings in the "8 Bootcamps YT Links" tab:
//   column A  Video ID     e.g. "KR-01"
//   column B  Bootcamp     e.g. "Root Chakra / Muladhara Chakra"
//   column C  Section      e.g. "Annamaya Kosha" (used as the title when D is blank)
//   column D  Video Title  the title shown in the portal
//   column F  YT Link      YouTube link, or "Pending" until the recording is ready
//
// Each run (Admin → Karma Recode Content → Sync now):
//   - bootcamps map to their folders in the order they appear in the sheet
//     (1st bootcamp → kr-bootcamp-sheet-1, …); a missing folder is created;
//   - every linked row is in its bootcamp's folder exactly once. The same
//     video may sit in several bootcamps (the "Common" videos), one copy each;
//   - titles follow the sheet, and the folder plays in sheet order (row 1 on
//     top). Videos in a bootcamp folder that the sheet no longer lists are
//     left in place, moved to the bottom, and reported.
// Nothing is ever deleted. Rows without a link are ignored until one is added.
//
// The sheet is read through its public CSV export ("anyone with the link can
// view"), so no Google credentials are needed.

import { createAdminClient } from "@/lib/supabase/admin"
import { extractVideoId } from "@/lib/youtube-oembed"

const SHEET_ID = "12v0uyB5omtVg-uIMY-vk7HliQbORbVbdTC9RAZmMZl4"
const SHEET_GID = "1565283394"
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${SHEET_GID}`

/**
 * Videos are listed newest-first in the portal. Giving each row a created_at
 * counted back from this fixed moment keeps them in sheet order (session 1 on
 * top), even for links added weeks later.
 */
const ORDER_ANCHOR = Date.UTC(2026, 10, 20, 0, 0, 0)

export type BootcampSyncReport = {
  foldersCreated: string[]
  added: { bootcamp: string; title: string }[]
  retitled: { bootcamp: string; title: string }[]
  skipped: { bootcamp: string; title: string; reason: string }[]
  waitingForLink: number
  /** Videos whose position in their folder changed. */
  reordered: number
  /** Videos in a bootcamp folder that the sheet doesn't list (left in place, at the bottom). */
  notInSheet: { bootcamp: string; title: string }[]
}

type SheetRow = { bootcamp: string; session: string; link: string; row: number }

/** Minimal RFC 4180 CSV parser (handles quotes, commas and newlines in cells). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        quoted = false
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ",") {
      row.push(cell)
      cell = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else {
      cell += ch
    }
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

const tidy = (s: string) => s.replace(/\s+/g, " ").trim()

/** Fix the sheet's recurring "Affrimation" typo in titles. */
const cleanTitle = (s: string) => tidy(s).replace(/affrimation/gi, "Affirmation")

/** The n-th bootcamp in the sheet lives in folder kr-bootcamp-sheet-n. */
const bootcampSlug = (n: number) => `kr-bootcamp-sheet-${n}`

/** "Pending", "Need to upload on YT" and the like are not links yet. */
const isLink = (s: string) => /^https?:\/\//i.test(s)

async function readSheet(): Promise<SheetRow[]> {
  const res = await fetch(CSV_URL, { cache: "no-store", redirect: "follow" })
  if (!res.ok) throw new Error(`Could not read the bootcamp sheet (HTTP ${res.status})`)
  const type = res.headers.get("content-type") ?? ""
  if (!type.includes("text/csv")) {
    throw new Error("The bootcamp sheet is not shared as 'anyone with the link can view'")
  }

  const rows = parseCsv(await res.text())
  const out: SheetRow[] = []
  // A blank Bootcamp cell means "same bootcamp as the row above"; a fully
  // blank row ends it.
  let current = ""
  rows.forEach((cells, i) => {
    const named = tidy(cells[1] ?? "")
    const section = cleanTitle(cells[2] ?? "")
    const title = cleanTitle(cells[3] ?? "")
    const link = tidy(cells[5] ?? "")
    if (!named && !section && !title && !link) {
      current = ""
      return
    }
    if (/^bootcamp$/i.test(named)) return // header
    if (named) current = named
    const session = title || section
    if (!current || !session) return
    out.push({ bootcamp: current, session, link: isLink(link) ? link : "", row: i + 1 })
  })
  return out
}

/** Where a row sits in its folder: earlier rows get later times, so they list first. */
const orderTime = (row: number) => new Date(ORDER_ANCHOR - row * 60_000).toISOString()

/** Videos the sheet doesn't list go below everything it does. */
const BOTTOM_ROW = 100_000

export async function syncKarmaRecodeBootcamps(
  opts: { dryRun?: boolean } = {}
): Promise<BootcampSyncReport> {
  const dryRun = opts.dryRun === true
  const rows = await readSheet()
  const admin = createAdminClient()

  const report: BootcampSyncReport = {
    foldersCreated: [],
    added: [],
    retitled: [],
    skipped: [],
    waitingForLink: rows.filter((r) => !r.link).length,
    reordered: 0,
    notInSheet: [],
  }

  // Bootcamps in sheet order → their folders, found by slug, created when missing.
  const bootcamps = [...new Set(rows.map((r) => r.bootcamp))]
  const folderIdByBootcamp = new Map<string, string>()
  for (const [i, name] of bootcamps.entries()) {
    const n = i + 1
    const slug = bootcampSlug(n)
    const { data: existing } = await admin
      .from("content_folders")
      .select("id")
      .eq("slug", slug)
      .maybeSingle()

    if (existing) {
      folderIdByBootcamp.set(name, existing.id)
      continue
    }

    report.foldersCreated.push(name)
    if (dryRun) {
      folderIdByBootcamp.set(name, `new:${slug}`)
      continue
    }
    const { data: created, error } = await admin
      .from("content_folders")
      .insert({
        name,
        slug,
        description: "Karma Recode bootcamp recordings.",
        is_karma_recode: true,
        parent_id: null,
        sort_order: 10 + n,
      })
      .select("id")
      .single()
    if (error || !created) throw new Error(`Could not create folder "${name}": ${error?.message}`)
    folderIdByBootcamp.set(name, created.id)
  }

  // Everything already in the bootcamp folders.
  const folderIds = [...folderIdByBootcamp.values()].filter((id) => !id.startsWith("new:"))
  const { data: existingVideos, error: readError } = await admin
    .from("video_summaries")
    .select("id, youtube_video_id, folder_id, title, created_at")
    .in("folder_id", folderIds.length ? folderIds : ["00000000-0000-0000-0000-000000000000"])
  if (readError) throw new Error(`Could not read existing videos: ${readError.message}`)

  const key = (folderId: string, videoId: string) => `${folderId}|${videoId}`
  const existingByKey = new Map(
    (existingVideos ?? []).map((v) => [key(v.folder_id as string, v.youtube_video_id as string), v])
  )
  const bootcampByFolder = new Map([...folderIdByBootcamp].map(([b, f]) => [f, b]))

  const seen = new Set<string>()
  const toInsert: Record<string, unknown>[] = []
  const updates: { id: string; patch: Record<string, unknown> }[] = []

  for (const r of rows.filter((r) => r.link)) {
    const videoId = extractVideoId(r.link)
    if (!videoId) {
      report.skipped.push({ bootcamp: r.bootcamp, title: r.session, reason: `Not a YouTube link: ${r.link}` })
      continue
    }
    const folderId = folderIdByBootcamp.get(r.bootcamp)!
    const k = key(folderId, videoId)
    if (seen.has(k)) {
      report.skipped.push({ bootcamp: r.bootcamp, title: r.session, reason: "Same link twice in this bootcamp" })
      continue
    }
    seen.add(k)

    const at = orderTime(r.row)
    const existing = existingByKey.get(k)
    if (existing) {
      const patch: Record<string, unknown> = {}
      if (existing.title !== r.session) {
        patch.title = r.session
        report.retitled.push({ bootcamp: r.bootcamp, title: r.session })
      }
      if (new Date(existing.created_at as string).getTime() !== new Date(at).getTime()) {
        patch.created_at = at
        report.reordered++
      }
      if (Object.keys(patch).length) updates.push({ id: existing.id as string, patch })
      continue
    }

    toInsert.push({
      folder_id: folderId,
      title: r.session,
      youtube_url: r.link,
      youtube_video_id: videoId,
      category: "recordings",
      is_published: true,
      created_at: at,
    })
    report.added.push({ bootcamp: r.bootcamp, title: r.session })
  }

  // In a bootcamp folder but not in the sheet: keep, move to the bottom.
  for (const v of existingVideos ?? []) {
    const k = key(v.folder_id as string, v.youtube_video_id as string)
    if (seen.has(k)) continue
    report.notInSheet.push({ bootcamp: bootcampByFolder.get(v.folder_id as string) ?? "?", title: v.title as string })
    const at = orderTime(BOTTOM_ROW)
    if (new Date(v.created_at as string).getTime() > new Date(at).getTime()) {
      updates.push({ id: v.id as string, patch: { created_at: at } })
      report.reordered++
    }
  }

  if (dryRun) return report

  for (const u of updates) {
    const { error } = await admin.from("video_summaries").update(u.patch).eq("id", u.id)
    if (error) throw new Error(`Could not update a video: ${error.message}`)
  }
  if (toInsert.length > 0) {
    const { error } = await admin.from("video_summaries").insert(toInsert)
    if (error) throw new Error(`Could not save the new videos: ${error.message}`)
  }

  return report
}
