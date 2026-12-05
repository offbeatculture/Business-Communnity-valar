"use client"

import { useEffect, useState, useCallback } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { VideoSummaryForm } from "@/components/admin/VideoSummaryForm"
import { BulkVideoForm } from "@/components/admin/BulkVideoForm"
import { BootcampSheetSync } from "@/components/admin/BootcampSheetSync"
import {
  FolderManager,
  type ContentFolder,
} from "@/components/admin/FolderManager"
import { AdminContentTable } from "@/components/admin/AdminContentTable"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { FolderCog, GraduationCap, Loader2, Sparkles, Video } from "lucide-react"
import { foldersInScope, type ContentScope } from "@/lib/folder-tree"
import { toast } from "sonner"
import type { ContentItem, Category } from "@/types"

/**
 * Uploading and organising recordings. "library" is the normal Recordings
 * section; "karma_recode" is the same tools working only on Karma Recode
 * folders, so the two never mix: each page shows, uploads into and moves
 * between its own folders only. "course" is the same again for paid single
 * courses (Admin → Courses).
 */
const COPY = {
  library: {
    eyebrow: "Admin",
    title: "Video Content Management",
    blurb:
      "Create and manage Dr Valar's breathwork session videos, YouTube summaries, and recording resources. Karma Recode videos are managed under Karma Recode Content, and paid courses under Courses.",
    add: "Add Videos",
    folders: "Folders",
    videos: "All Videos",
    empty: null,
  },
  karma_recode: {
    eyebrow: "Members only",
    title: "Karma Recode Content",
    blurb:
      "Videos here appear only in the Karma Recode tab, for Karma Recode members. They never show in Recordings.",
    add: "Add Karma Recode Videos",
    folders: "Karma Recode Folders",
    videos: "Karma Recode Videos",
    empty: "No Karma Recode folders yet.",
  },
  course: {
    eyebrow: "Sold separately",
    title: "All Courses",
    blurb:
      "Each top-level folder here is one course. Only people given the course under Course Buyers can watch it (under My Courses) — Lifinity and Karma Recode members don't see it unless they buy it. Course videos never show in Recordings or Karma Recode.",
    add: "Add Course Videos",
    folders: "Courses",
    videos: "Course Videos",
    empty: "No courses yet.",
  },
} as const

export function AdminContentManager({ scope }: { scope: ContentScope }) {
  const isKr = scope === "karma_recode"
  const isCourse = scope === "course"
  const copy = COPY[scope]
  const [items, setItems] = useState<ContentItem[]>([])
  const [folders, setFolders] = useState<ContentFolder[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)

  // Every recording, drafts included. This used to read /api/content — the
  // member list — which is published-only and capped at 12 per page, so the
  // table only ever showed the 12 newest.
  const fetchItems = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/content/videos")
      if (!res.ok) throw new Error()
      const data = await res.json()
      setItems(data.data ?? [])
    } catch {
      toast.error("Failed to load recordings")
    }
  }, [])

  // One folder list for the folder manager and the video table's
  // "Move to folder" picker, so they never disagree.
  const fetchFolders = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/content-folders")
      if (!res.ok) throw new Error()
      const data = await res.json()
      setFolders(data.data ?? [])
    } catch {
      toast.error("Failed to load folders")
    }
  }, [])

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchItems(), fetchFolders()])
  }, [fetchItems, fetchFolders])

  useEffect(() => {
    async function loadAll() {
      try {
        const [catRes] = await Promise.all([
          fetch("/api/categories"),
          fetchItems(),
          fetchFolders(),
        ])

        if (catRes.ok) {
          const catData = await catRes.json()
          setCategories(catData)
        }
      } catch {
        console.error("Failed to load admin video content data")
      } finally {
        setLoading(false)
      }
    }

    loadAll()
  }, [fetchItems, fetchFolders])

  // This page's folders, and the videos inside them. Videos with no folder
  // belong to Recordings.
  const scopedFolders = foldersInScope(folders, scope)
  const scopedIds = new Set(scopedFolders.map((f) => f.id))
  const scopedItems = items.filter((item) => {
    const folderId = (item as { folder_id?: string | null }).folder_id ?? null
    return folderId ? scopedIds.has(folderId) : scope === "library"
  })

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm font-medium text-primary">{copy.eyebrow}</p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold">
          {isKr && <Sparkles className="size-6 text-primary" />}
          {isCourse && <GraduationCap className="size-6 text-primary" />}
          {copy.title}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{copy.blurb}</p>
      </div>

      {isKr && <BootcampSheetSync onSynced={refreshAll} />}

      {/* Create Video Content */}
      <Card className="border-border/70 bg-card shadow-sm">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10">
              <Video className="size-5 text-primary" />
            </div>

            <div>
              <CardTitle>{copy.add}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Add one video with a full AI summary, or paste a batch of
                YouTube links to publish a whole month at once.
              </p>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <Tabs defaultValue="single">
            <TabsList className="mb-5">
              <TabsTrigger value="single">One video</TabsTrigger>
              <TabsTrigger value="bulk">Multiple videos</TabsTrigger>
            </TabsList>

            <TabsContent value="single">
              {/* Both forms can create a folder on the way, so refresh both. */}
              <VideoSummaryForm
                categories={categories}
                onSuccess={refreshAll}
                scope={scope}
              />
            </TabsContent>

            <TabsContent value="bulk">
              <BulkVideoForm onSuccess={refreshAll} scope={scope} />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* Folders and cover images */}
      <Card className="border-border/70 bg-card shadow-sm">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10">
              <FolderCog className="size-5 text-primary" />
            </div>

            <div>
              <CardTitle>
                {copy.folders} ({scopedFolders.length})
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Rename a folder, set its cover, or tick several and move them
                inside another folder.
              </p>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {copy.empty && scopedFolders.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {copy.empty} Create one with <strong>New folder</strong> in the One video form above
              {isCourse && (
                <>
                  , or tick <strong>Sold as a course</strong> on an existing folder in Recordings or
                  Karma Recode Content
                </>
              )}
              .
            </p>
          ) : (
            <FolderManager folders={scopedFolders} onChange={refreshAll} />
          )}
        </CardContent>
      </Card>

      {/* Video Table */}
      <Card className="border-border/70 bg-card shadow-sm">
        <CardHeader>
          <CardTitle>
            {copy.videos} ({scopedItems.length})
          </CardTitle>
        </CardHeader>

        <CardContent>
          <AdminContentTable
            items={scopedItems}
            categories={categories}
            folders={scopedFolders}
            onRefresh={refreshAll}
          />
        </CardContent>
      </Card>
    </div>
  )
}