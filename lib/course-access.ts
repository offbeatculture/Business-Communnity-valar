import "server-only"

import { createClient } from "@/lib/supabase/server"
import { descendantIds } from "@/lib/folder-tree"

// Single-course purchases. An admin grants a folder to an email (see
// 20261204_course_access.sql); the buyer then sees it under "My Courses".
// The database is the real gate: a granted folder's videos are readable only
// to its grant holders (and whoever else could already read them).

export type MyCourse = {
  folderId: string
  name: string
  description: string | null
  coverImageUrl: string | null
  /** null = lifetime */
  expiresAt: string | null
  videoCount: number
}

type FolderRow = {
  id: string
  name: string
  description: string | null
  cover_image_url: string | null
  parent_id: string | null
  sort_order: number
  created_at: string
}

/** The signed-in person's live course grants, with folder details. */
export async function getMyCourses(): Promise<MyCourse[]> {
  const supabase = await createClient()
  const nowIso = new Date().toISOString()

  // RLS returns only this person's own rows.
  const { data: grants, error } = await supabase
    .from("course_access")
    .select("folder_id, expires_at")
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)

  if (error || !grants?.length) return []

  const { data: folders } = await supabase
    .from("content_folders")
    .select("id, name, description, cover_image_url, parent_id, sort_order, created_at")

  const all = (folders ?? []) as FolderRow[]
  const courses: MyCourse[] = []

  for (const g of grants) {
    const folder = all.find((f) => f.id === g.folder_id)
    if (!folder) continue
    const { count } = await supabase
      .from("video_summaries")
      .select("id", { count: "exact", head: true })
      .in("folder_id", [folder.id, ...descendantIds(all, folder.id)])
    courses.push({
      folderId: folder.id,
      name: folder.name,
      description: folder.description,
      coverImageUrl: folder.cover_image_url,
      expiresAt: g.expires_at as string | null,
      videoCount: count ?? 0,
    })
  }

  return courses.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))
}

/**
 * Whether the signed-in person has full Lifinity access — the same rule as
 * middleware.ts: the team, a live subscription, live Karma Recode, or the
 * temporary autopay grace.
 */
export async function hasLifinityAccess(): Promise<boolean> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return false

  const nowIso = new Date().toISOString()
  const [{ data: subs }, { data: who }, { data: kr }] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("status, expires_at, recurring_status, razorpay_subscription_id")
      .eq("user_id", user.id),
    supabase.from("profiles").select("role").eq("user_id", user.id).maybeSingle(),
    supabase.rpc("can_view_karma_recode"),
  ])

  if (["admin", "recording_admin", "staff"].includes(who?.role ?? "")) return true
  if (kr === true) return true
  return (subs ?? []).some(
    (s) =>
      (s.status === "active" && s.expires_at > nowIso) ||
      (s.recurring_status === "active" && !!s.razorpay_subscription_id)
  )
}
