import { CourseAccessManager } from "@/components/admin/CourseAccessManager"
import { PageHeader } from "@/components/admin/billing/ui"

export const metadata = { title: "Course Access" }

export default function AdminCourseAccessPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Course Access"
        description="People who bought a single course. They see only the courses ticked here, under “My Courses”. Lifinity members who buy a course get it as an extra tab."
      />
      <CourseAccessManager />
    </div>
  )
}
