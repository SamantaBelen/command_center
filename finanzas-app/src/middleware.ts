import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { AUTH_COOKIE, expectedToken } from "./lib/auth";

export const config = {
  matcher: ["/((?!login|api/auth|_next/static|_next/image|manifest.json|icons|favicon.ico).*)"],
};

export async function middleware(req: NextRequest) {
  // Automation bypass: a scheduled task / routine can POST the Teller sync with
  // a shared secret header instead of the login cookie.
  if (req.nextUrl.pathname === "/api/teller/sync") {
    const secret = process.env.SYNC_SECRET;
    if (secret && req.headers.get("x-sync-key") === secret) {
      return NextResponse.next();
    }
  }

  const cookie = req.cookies.get(AUTH_COOKIE)?.value;
  const expected = await expectedToken();
  const authed = expected !== null && cookie === expected;
  if (authed) return NextResponse.next();

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  return NextResponse.redirect(url);
}
