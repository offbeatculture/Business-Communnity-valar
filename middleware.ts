import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

// Routes that don't need auth
const publicRoutes = ["/", "/login", "/reset-password", "/plans", "/payment-success", "/set-password" , "/access-account", "/1499" , "/plans/1499",]

// Routes that authenticated users can access even without active subscription
const noSubscriptionRoutes = ["/subscription", "/profile", "/setup", "/renew", "/community-support"]

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // IMPORTANT: Do NOT use supabase.auth.getSession() in middleware
  // Use getUser() instead for security
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const pathname = request.nextUrl.pathname
// TEMP DEBUG ROUTE — remove after setting password
if (pathname === "/api/debug-set-password") {
  return supabaseResponse
}
  // Public routes — pass through
  if (publicRoutes.some((route) => pathname === route) || pathname.startsWith("/auth/")) {
    // If user is already logged in and visiting login page, redirect to dashboard
    if (user && pathname === "/login") {
      const url = request.nextUrl.clone()
      url.pathname = "/dashboard"
      return NextResponse.redirect(url)
    }
    return supabaseResponse
  }

  // API webhook routes — pass through (verified by their own signature check)
  if (pathname.startsWith("/api/webhooks")) {
    return supabaseResponse
  }

  // Onboarding API routes — pass through (no auth required)
  if (pathname.startsWith("/api/onboarding") || pathname.startsWith("/api/auth/magic-link")) {
    return supabaseResponse
  }

  // 7 Forces Business Audit — public funnel entry, no auth required
  if (pathname === "/audit" || pathname.startsWith("/audit/") || pathname.startsWith("/api/audit/")) {
    return supabaseResponse
  }

  // Long-form Assessment — invite-token IS the auth, no login required.
  // Founders open the magic link; /api/invites/[token]/resolve gates access.
  if (
    pathname === "/assess" ||
    pathname.startsWith("/assess/") ||
    pathname.startsWith("/api/invites/") ||
    pathname.startsWith("/api/diagnostic/")
  ) {
    return supabaseResponse
  }

  // No user — redirect to login
  if (!user) {
    const url = request.nextUrl.clone()
    url.pathname = "/login"
    return NextResponse.redirect(url)
  }

  // Combined profile query (one DB call for password_set + business_name + role)
  const skipProfileCheck =
    pathname.startsWith("/api/") ||
    pathname.startsWith("/set-password")

  if (!skipProfileCheck) {
const { data: profile } = await supabase
  .from("profiles")
  .select("full_name, phone, city, password_set, role")
  .eq("user_id", user.id)
  .maybeSingle()
    // Password not yet set — redirect to /set-password
    // Strict check: only false triggers redirect (NULL and true pass through)
    if (profile && profile.password_set === false && !pathname.startsWith("/set-password")) {
      const url = request.nextUrl.clone()
      url.pathname = "/set-password"
      return NextResponse.redirect(url)
    }

    // Admin routes — check admin role
    if (pathname.startsWith("/admin")) {
      if (profile?.role !== "admin") {
        const url = request.nextUrl.clone()
        url.pathname = "/dashboard"
        return NextResponse.redirect(url)
      }
      return supabaseResponse
    }

    // Setup redirect — incomplete profile goes to /setup
    const skipSetupCheck =
      pathname.startsWith("/setup") ||
      pathname.startsWith("/profile") ||
      pathname.startsWith("/members")

const isProfileComplete =
  !!profile?.full_name?.trim() &&
  !!profile?.phone?.trim() &&
  !!profile?.city?.trim()

if (!skipSetupCheck && !isProfileComplete) {
  const url = request.nextUrl.clone()
  url.pathname = "/setup"
  return NextResponse.redirect(url)
}
  }

  // Skip subscription check for routes that don't require it
  const isNoSubRoute = noSubscriptionRoutes.some(
    (route) => pathname === route || pathname.startsWith(route + "/")
  )

  if (!isNoSubRoute && !pathname.startsWith("/api/")) {
    // Expired members go to /renew, the renewal page, at their own price.
    // Access is decided by the expiry date, not by `status`: nothing flips a
    // lapsed row away from 'active'.
    const nowIso = new Date().toISOString()

    const [{ data: subs }, { data: who }, { data: kr }, { data: courses }] = await Promise.all([
      supabase
        .from("subscriptions")
        .select("status, expires_at, recurring_status, razorpay_subscription_id")
        .eq("user_id", user.id),
      supabase.from("profiles").select("role").eq("user_id", user.id).maybeSingle(),
      // Database helper: true for current Karma Recode members (and the team).
      supabase.rpc("can_view_karma_recode"),
      // True when they've bought at least one single course (course_access).
      supabase.rpc("has_course_access"),
    ])

    const isTeam = ["admin", "recording_admin", "staff"].includes(who?.role ?? "")
    // Any tier counts: 'library' is just the database default for members
    // added by the team, and is the same Lifinity Membership.
    const hasLiveSub = (subs ?? []).some(
      (s) => s.status === "active" && s.expires_at > nowIso
    )
    const hasLiveKarmaRecode = kr === true

    // TEMPORARY grace: members whose autopay is still on keep access. Their
    // subscriptions are on the old Razorpay account, whose renewals no longer
    // reach the portal, so an old expiry date here does not mean they stopped
    // paying. Remove once those renewals are reconciled.
    const autopayGrace = (subs ?? []).some(
      (s) => s.recurring_status === "active" && !!s.razorpay_subscription_id
    )

    if (!isTeam && !hasLiveSub && !hasLiveKarmaRecode && !autopayGrace) {
      // Bought single courses but not Lifinity: only their courses.
      const onCourses = pathname === "/my-courses" || pathname.startsWith("/my-courses/")
      if (courses === true && onCourses) return supabaseResponse

      const url = request.nextUrl.clone()
      url.pathname = courses === true ? "/my-courses" : "/renew"
      url.search = ""
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
