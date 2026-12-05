import { CourseAccessManager } from "@/components/admin/CourseAccessManager"
import { PageHeader } from "@/components/admin/billing/ui"

export const metadata = { title: "Course Buyers" }

export default function AdminCourseBuyersPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Course Buyers"
        description="People who bought a course. They see only the courses ticked here, under “My Courses”, as soon as they sign in. Lifinity and Karma Recode members keep everything they have and get the course as an extra “My Courses” tab."
      />
      <CourseAccessManager />
    </div>
  )
}
