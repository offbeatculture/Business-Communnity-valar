import { AdminContentManager } from "@/components/admin/AdminContentManager"

export const metadata = { title: "All Courses" }

export default function AdminCoursesPage() {
  return <AdminContentManager scope="course" />
}
