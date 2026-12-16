import { NextResponse, type NextRequest } from "next/server";

const isDev = process.env.NODE_ENV === "development";

function supabaseOrigin(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "";
  }
}

/** A fresh nonce per page view; only scripts carrying it (and what they load) may run. */
function csp(nonce: string): string {
  const supa = supabaseOrigin();
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // React writes some inline style attributes; styles can't run code
    "style-src 'self' 'unsafe-inline'",
    // data:/blob: for photo previews and the drawing; Supabase for organizer thumbnails
    `img-src 'self' data: blob: ${supa}`.trim(),
    "font-src 'self'",
    // the organizer page signs in with Supabase Auth from the browser
    `connect-src 'self' ${supa}${isDev ? " ws:" : ""}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** Cross-site browser requests may not change anything here. */
function crossSite(req: NextRequest): boolean {
  if (req.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false; // non-browser clients; everything is still validated and rate limited
  try {
    return new URL(origin).host !== req.headers.get("host");
  } catch {
    return true;
  }
}

export function proxy(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/api/")) {
    if (req.method !== "GET" && req.method !== "HEAD" && crossSite(req)) {
      return NextResponse.json({ errors: ["Cross-site requests are not allowed."] }, { status: 403 });
    }
    return NextResponse.next();
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = csp(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", policy);
  return res;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|logo.png|icon.png|apple-icon.png).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
