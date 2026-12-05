// Single-course access: who bought which course (folder), until when.
//
// GET    — every grant, with folder names and whether the person has an
//          account, plus the folders that can be granted.
// POST   — grant one or more folders to an email. Creates the portal account
//          when there isn't one (no email is sent — the admin presses
//          "Send login email" separately). An optional password is set on a
//          NEW account only; an existing account's password is never changed
//          here (use Temp Password for that).
// PATCH  — change one grant's end date (null = lifetime).
// DELETE — remove one grant (?id=).

import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { createAdminClient } from "@/lib/supabase/admin"
import { requireAdmin, logAdminAction } from "@/lib/admin-audit"

const grantSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(255)),
  full_name: z.string().trim().min(1).max(120),
  folder_ids: z.array(z.uuid()).min(1).max(50),
  /** ISO date-time, or null for lifetime. */
  expires_at: z.iso.datetime().nullable(),
  notes: z.string().max(500).optional(),
  /** Optional sign-in password for a new account. */
  password: z.string().min(8).max(72).optional(),
})

const patchSchema = z.object({
  id: z.uuid(),
  expires_at: z.iso.datetime().nullable(),
})

export async function GET() {
  const auth = await requireAdmin()
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const admin = createAdminClient()
  const loadFolders = (select: string) =>
    admin.from("content_folders").select(select).order("sort_order").order("name")
  const [{ data: grants, error }, firstFolders] = await Promise.all([
    admin
      .from("course_access")
      .select("id, email, folder_id, expires_at, notes, created_at")
      .order("created_at", { ascending: false }),
    loadFolders("id, name, parent_id, is_karma_recode, is_course, sort_order"),
  ])
  // Before the course-folders migration runs, is_course doesn't exist yet.
  const { data: folders } = firstFolders.error?.message.includes("is_course")
    ? await loadFolders("id, name, parent_id, is_karma_recode, sort_order")
    : firstFolders

  if (error) {
    return NextResponse.json(
      { error: `Couldn't read course access — has the 20261204_course_access.sql migration been run? (${error.message})` },
      { status: 500 },
    )
  }

  // Map emails to accounts so the page can show names and "Send login email".
  const emails = [...new Set((grants ?? []).map((g) => g.email))]
  const people: Record<string, { profileId: string | null; name: string | null; lastLogin: string | null }> = {}
  await Promise.all(
    emails.map(async (email) => {
      const { data: userId } = await admin.rpc("get_user_id_by_email", { p_email: email })
      if (!userId) {
        people[email] = { profileId: null, name: null, lastLogin: null }
        return
      }
      const [{ data: profile }, { data: u }] = await Promise.all([
        admin.from("profiles").select("id, full_name").eq("user_id", userId).maybeSingle(),
        admin.auth.admin.getUserById(userId as string),
      ])
      people[email] = {
        profileId: profile?.id ?? null,
        name: profile?.full_name ?? null,
        lastLogin: u?.user?.last_sign_in_at ?? null,
      }
    }),
  )

  return NextResponse.json({ grants: grants ?? [], folders: folders ?? [], people })
}

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const parsed = grantSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", details: parsed.error.issues }, { status: 400 })
  }
  const { email, full_name, folder_ids, expires_at, notes, password } = parsed.data
  const admin = createAdminClient()

  // 1. Make sure the person has an account.
  let created = false
  let { data: userId } = await admin.rpc("get_user_id_by_email", { p_email: email })
  if (!userId) {
    const { data: newUser, error: createErr } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { full_name },
      ...(password ? { password } : {}),
    })
    if (createErr || !newUser?.user) {
      return NextResponse.json({ error: createErr?.message ?? "Could not create the account" }, { status: 500 })
    }
    userId = newUser.user.id
    created = true
    // password_set drives the /set-password redirect: an admin-chosen password
    // counts as set, so the buyer goes straight in.
    await admin
      .from("profiles")
      .upsert({ user_id: userId, full_name, ...(password ? { password_set: true } : {}) }, { onConflict: "user_id" })
  }

  const { data: profile } = await admin.from("profiles").select("id").eq("user_id", userId).maybeSingle()

  // 2. Grant the courses (re-granting a course updates its end date).
  const { error: grantErr } = await admin.from("course_access").upsert(
    folder_ids.map((folder_id) => ({ email, folder_id, expires_at, notes: notes ?? null })),
    { onConflict: "email,folder_id" },
  )
  if (grantErr) {
    return NextResponse.json(
      { error: `${created ? "Account created, but " : ""}couldn't save the course access: ${grantErr.message}` },
      { status: 500 },
    )
  }

  await logAdminAction({
    adminUserId: auth.userId,
    adminEmail: auth.email,
    targetUserId: userId as string,
    targetProfileId: profile?.id ?? null,
    action: "grant_course_access",
    // Whether a password was set, never the password itself.
    detail: { email, folder_ids, expires_at, account_created: created, password_set_by_admin: created && !!password },
    note: notes ?? null,
  })

  return NextResponse.json({
    ok: true,
    created,
    passwordSet: created && !!password,
    // A password was typed but the account already existed, so it was left alone.
    passwordSkipped: !created && !!password,
    profileId: profile?.id ?? null,
  })
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const parsed = patchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 })

  const admin = createAdminClient()
  const { data, error } = await admin
    .from("course_access")
    .update({ expires_at: parsed.data.expires_at })
    .eq("id", parsed.data.id)
    .select("email, folder_id")
    .maybeSingle()
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Not found" }, { status: 404 })

  await logAdminAction({
    adminUserId: auth.userId,
    adminEmail: auth.email,
    action: "update_course_access",
    detail: { ...data, expires_at: parsed.data.expires_at },
  })
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin()
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const id = new URL(request.url).searchParams.get("id") ?? ""
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid id" }, { status: 400 })

  const admin = createAdminClient()
  const { data, error } = await admin
    .from("course_access")
    .delete()
    .eq("id", id)
    .select("email, folder_id")
    .maybeSingle()
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Not found" }, { status: 404 })

  await logAdminAction({
    adminUserId: auth.userId,
    adminEmail: auth.email,
    action: "remove_course_access",
    detail: data,
  })
  return NextResponse.json({ ok: true })
}
