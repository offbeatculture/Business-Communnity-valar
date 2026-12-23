// Stream an audio item (video_summaries.audio_path) from the private
// `resources` bucket.
//
// The row is read through the member's own session, so the database rules
// decide: a Karma Recode audio comes back empty for anyone who isn't a current
// Karma Recode member (or the team), a course audio for anyone without the
// course. Allowed listeners are redirected to a short-lived signed URL, which
// the browser's audio player follows (seeking works through it).

import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"

const SIGNED_URL_SECONDS = 60 * 60

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const { data: item } = await supabase
    .from("video_summaries")
    .select("id, audio_path")
    .eq("id", id)
    .maybeSingle()

  if (!item?.audio_path) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const { data: signed, error } = await createAdminClient()
    .storage.from("resources")
    .createSignedUrl(item.audio_path as string, SIGNED_URL_SECONDS)

  if (error || !signed) {
    console.error("Audio signed URL error:", error)
    return NextResponse.json({ error: "Could not load the audio" }, { status: 500 })
  }

  const res = NextResponse.redirect(signed.signedUrl, 302)
  res.headers.set("Cache-Control", "private, no-store")
  return res
}
