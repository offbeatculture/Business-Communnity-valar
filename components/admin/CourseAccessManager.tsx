"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { GraduationCap, Loader2, Mail, Plus, Search, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyState, Panel, Pill } from "@/components/admin/billing/ui"

type Grant = { id: string; email: string; folder_id: string; expires_at: string | null; notes: string | null; created_at: string }
type Folder = { id: string; name: string; parent_id: string | null; is_karma_recode: boolean; is_course?: boolean }
type Person = { profileId: string | null; name: string | null; lastLogin: string | null }

type Duration = "lifetime" | "365" | "180" | "90" | "custom"

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })

/** End of the chosen day in IST, as ISO. */
const endOfDayIst = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T23:59:59+05:30`).toISOString()

function expiryFor(duration: Duration, customDate: string): string | null | undefined {
  if (duration === "lifetime") return null
  if (duration === "custom") return customDate ? endOfDayIst(customDate) : undefined
  return new Date(new Date().getTime() + Number(duration) * 86_400_000).toISOString()
}

export function CourseAccessManager() {
  const [grants, setGrants] = useState<Grant[]>([])
  const [folders, setFolders] = useState<Folder[]>([])
  const [people, setPeople] = useState<Record<string, Person>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [q, setQ] = useState("")

  // Grant form
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [duration, setDuration] = useState<Duration>("lifetime")
  const [customDate, setCustomDate] = useState("")
  const [notes, setNotes] = useState("")
  const [password, setPassword] = useState("")
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/admin/course-access")
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed to load")
      setGrants(data.grants)
      setFolders(data.folders)
      setPeople(data.people)
      setLoadError(null)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Failed to load")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const folderName = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders])

  // Top-level folders first — courses (Admin → Courses) before everything
  // else — children indented under their parent.
  const folderOptions = useMemo(() => {
    const out: { folder: Folder; depth: number }[] = []
    const walk = (parent: string | null, depth: number) => {
      const level = folders.filter((x) => x.parent_id === parent)
      if (parent === null) level.sort((a, b) => Number(!!b.is_course) - Number(!!a.is_course))
      for (const f of level) {
        out.push({ folder: f, depth })
        walk(f.id, depth + 1)
      }
    }
    walk(null, 0)
    return out
  }, [folders])

  const byPerson = useMemo(() => {
    const map = new Map<string, Grant[]>()
    for (const g of grants) map.set(g.email, [...(map.get(g.email) ?? []), g])
    const term = q.trim().toLowerCase()
    return [...map.entries()].filter(
      ([e, gs]) =>
        !term ||
        e.includes(term) ||
        (people[e]?.name ?? "").toLowerCase().includes(term) ||
        gs.some((g) => (folderName.get(g.folder_id) ?? "").toLowerCase().includes(term))
    )
  }, [grants, q, people, folderName])

  async function grant(e: React.FormEvent) {
    e.preventDefault()
    const expires_at = expiryFor(duration, customDate)
    if (expires_at === undefined) return toast.error("Pick an end date")
    if (picked.size === 0) return toast.error("Tick at least one course")
    if (password && password.length < 8) return toast.error("Password must be at least 8 characters")
    setSaving(true)
    try {
      const res = await fetch("/api/admin/course-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, full_name: name, folder_ids: [...picked], expires_at, notes: notes || undefined, password: password || undefined }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed")
      const courses = `${picked.size} course${picked.size === 1 ? "" : "s"}`
      toast.success(
        data.passwordSet
          ? `Account created with your password and ${courses} added. They can sign in at the login page now.`
          : data.created
            ? `Account created and ${courses} added. Press “Send login email” when ready.`
            : `${courses} added to the existing account.`
      )
      if (data.passwordSkipped) {
        toast.warning("This email already had an account, so its password was not changed. Use Members → Temp Password if needed.")
      }
      setEmail("")
      setName("")
      setPicked(new Set())
      setNotes("")
      setPassword("")
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed")
    } finally {
      setSaving(false)
    }
  }

  async function sendLogin(personEmail: string) {
    const p = people[personEmail]
    if (!p?.profileId) return toast.error("This person has no profile yet")
    if (!window.confirm(`Email a login link to ${personEmail}?`)) return
    setBusy(`login:${personEmail}`)
    try {
      const res = await fetch(`/api/admin/members/${p.profileId}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend_login" }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed")
      toast.success(data.message ?? "Login link sent")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed")
    } finally {
      setBusy(null)
    }
  }

  async function changeEnd(g: Grant, value: string) {
    const expires_at = value === "" ? null : endOfDayIst(value)
    setBusy(g.id)
    try {
      const res = await fetch("/api/admin/course-access", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: g.id, expires_at }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed")
      toast.success(expires_at ? `Access now ends ${fmt(expires_at)}` : "Access is now lifetime")
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed")
    } finally {
      setBusy(null)
    }
  }

  async function remove(g: Grant) {
    if (!window.confirm(`Remove “${folderName.get(g.folder_id)}” from ${g.email}?`)) return
    setBusy(g.id)
    try {
      const res = await fetch(`/api/admin/course-access?id=${g.id}`, { method: "DELETE" })
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed")
      toast.success("Course access removed")
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed")
    } finally {
      setBusy(null)
    }
  }

  const nowMs = new Date().getTime()

  return (
    <div className="space-y-6">
      <Panel
        title="Give course access"
        description="For someone who bought a single course. If they have no account yet, one is created — no email goes out until you press “Send login email”."
      >
        <form onSubmit={grant} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-medium">Email</span>
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="buyer@example.com" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Full name</span>
              <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="As it should appear in the portal" />
            </label>
            <label className="space-y-1 text-sm sm:col-span-2">
              <span className="font-medium">Password (optional)</span>
              <Input
                type="text"
                autoComplete="new-password"
                minLength={8}
                maxLength={72}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters — leave blank to send a login email instead"
              />
              <span className="block text-xs text-muted-foreground">
                Used only when a new account is created. An existing account keeps its current password.
              </span>
            </label>
          </div>

          <div className="space-y-1 text-sm">
            <span className="font-medium">Courses ({picked.size} selected)</span>
            <div className="max-h-64 overflow-y-auto rounded-lg border p-2">
              {folderOptions.length === 0 && <p className="p-2 text-muted-foreground">No folders yet.</p>}
              {folderOptions.map(({ folder, depth }) => (
                <label
                  key={folder.id}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-muted/50"
                  style={{ paddingLeft: 8 + depth * 18 }}
                >
                  <input
                    type="checkbox"
                    checked={picked.has(folder.id)}
                    onChange={(e) => {
                      const next = new Set(picked)
                      if (e.target.checked) next.add(folder.id)
                      else next.delete(folder.id)
                      setPicked(next)
                    }}
                  />
                  <span>{folder.name}</span>
                  {folder.is_course && <Pill tone="brand">Course</Pill>}
                  {folder.is_karma_recode && <Pill tone="brand">Karma Recode</Pill>}
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span className="font-medium">Access for</span>
              <select
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                value={duration}
                onChange={(e) => setDuration(e.target.value as Duration)}
              >
                <option value="lifetime">Lifetime</option>
                <option value="365">1 year</option>
                <option value="180">6 months</option>
                <option value="90">3 months</option>
                <option value="custom">Until a date…</option>
              </select>
            </label>
            {duration === "custom" && (
              <label className="space-y-1 text-sm">
                <span className="font-medium">End date</span>
                <Input type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} />
              </label>
            )}
            <label className="space-y-1 text-sm sm:col-span-1">
              <span className="font-medium">Note (optional)</span>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Paid ₹2,999 on 4 Dec" />
            </label>
          </div>

          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            Give access
          </Button>
        </form>
      </Panel>

      <Panel
        title={`Course buyers (${byPerson.length})`}
        actions={
          <div className="relative w-56">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Name, email or course" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        }
      >
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        ) : loadError ? (
          <p className="text-sm text-red-600">{loadError}</p>
        ) : byPerson.length === 0 ? (
          <EmptyState icon={GraduationCap} title="No course buyers yet">
            People you give course access to appear here.
          </EmptyState>
        ) : (
          <div className="divide-y">
            {byPerson.map(([personEmail, gs]) => {
              const p = people[personEmail]
              return (
                <div key={personEmail} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{p?.name ?? personEmail}</p>
                      <p className="text-xs text-muted-foreground">
                        {personEmail} · {p?.lastLogin ? `last login ${fmt(p.lastLogin)}` : "never logged in"}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => sendLogin(personEmail)}
                      disabled={busy === `login:${personEmail}` || !p?.profileId}
                    >
                      {busy === `login:${personEmail}` ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
                      Send login email
                    </Button>
                  </div>
                  <ul className="space-y-1.5">
                    {gs.map((g) => {
                      const expired = g.expires_at !== null && Date.parse(g.expires_at) < nowMs
                      return (
                        <li key={g.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                          <GraduationCap className="size-4 text-primary" />
                          <span className="font-medium">{folderName.get(g.folder_id) ?? "Deleted folder"}</span>
                          {expired ? (
                            <Pill tone="bad">Ended {fmt(g.expires_at!)}</Pill>
                          ) : (
                            <Pill tone="good">{g.expires_at ? `Until ${fmt(g.expires_at)}` : "Lifetime"}</Pill>
                          )}
                          <span className="ml-auto flex items-center gap-1.5">
                            <span className="text-xs text-muted-foreground">End date</span>
                            <Input
                              type="date"
                              className="h-8 w-36"
                              defaultValue={g.expires_at ? g.expires_at.slice(0, 10) : ""}
                              disabled={busy === g.id}
                              onBlur={(e) => {
                                const before = g.expires_at ? g.expires_at.slice(0, 10) : ""
                                if (e.target.value !== before) void changeEnd(g, e.target.value)
                              }}
                              title="Clear the date for lifetime access"
                            />
                            <Button size="icon-sm" variant="ghost" onClick={() => remove(g)} disabled={busy === g.id} title="Remove access">
                              <Trash2 className="size-4" />
                            </Button>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })}
          </div>
        )}
      </Panel>
    </div>
  )
}
