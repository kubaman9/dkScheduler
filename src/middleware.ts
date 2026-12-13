import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { withAuth, type NextRequestWithAuth } from "next-auth/middleware";
import { getToken } from "next-auth/jwt";

/**
 * Route-level gate. Runs on the edge and only reads the JWT — the API routes
 * re-check the role against the database, so this is convenience plus defence
 * in depth, never the only check.
 *
 * Pages redirect to /login when the user isn't allowed; API routes must answer
 * with JSON instead, otherwise `fetch()` in the browser follows a 307 to an
 * HTML sign-in page and the caller sees a parse error instead of "403".
 */
const pageMiddleware = withAuth({
  pages: { signIn: "/login" },
  callbacks: {
    authorized({ token, req }) {
      const path = req.nextUrl.pathname;
      if (!token?.id) return false;
      // Masters Club members assist classes; hours pages are for instructors and admins.
      return pageAllowed(token.role, path);
    },
  },
});

async function apiMiddleware(request: NextRequest) {
  const token = await getToken({ req: request });
  const path = request.nextUrl.pathname;

  if (!token?.id) {
    return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
  }
  if (path.startsWith("/api/admin") && token.role !== "admin") {
    return NextResponse.json({ error: "You do not have permission to do that." }, { status: 403 });
  }
  const staffOnly = path.startsWith("/api/timesheets") || path.startsWith("/api/instructors");
  if (staffOnly && token.role !== "staff" && token.role !== "admin") {
    return NextResponse.json({ error: "You do not have permission to do that." }, { status: 403 });
  }
  return NextResponse.next();
}

function pageAllowed(role: unknown, path: string): boolean {
  if (path.startsWith("/admin")) return role === "admin";
  const staff = role === "staff" || role === "admin";
  if (path.startsWith("/timesheet")) return staff;
  return staff || role === "masters";
}

export default async function middleware(request: NextRequest, event: NextFetchEvent) {
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/")) {
    return apiMiddleware(request);
  }
  // Signed in but not allowed on this page (e.g. a Masters Club member opening
  // /timesheet): send them home rather than back to the sign-in form.
  const token = await getToken({ req: request });
  if (token?.id && !pageAllowed(token.role, path)) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }
  return pageMiddleware(request as NextRequestWithAuth, event);
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/timesheet/:path*",
    "/teach/:path*",
    "/admin/:path*",
    "/api/admin/:path*",
    "/api/timesheets/:path*",
    "/api/instructors/:path*",
  ],
};
