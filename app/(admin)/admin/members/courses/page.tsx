import { redirect } from "next/navigation"

// Moved to Admin → Courses → Course Buyers.
export default function OldCourseAccessPage() {
  redirect("/admin/courses/buyers")
}
