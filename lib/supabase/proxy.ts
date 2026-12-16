import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig, withIframeCookieOptions } from "./config";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const config = getSupabasePublicConfig();
  if (!config) {
    // Allow public/guest rendering without crashing before Supabase Secrets are set
    return supabaseResponse;
  }

  const proto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    .trim()
    .toLowerCase();
  const isHttps = proto === "https" || request.nextUrl.protocol === "https:";

  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      encode: "tokens-only",
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(
            name,
            value,
            withIframeCookieOptions(options, isHttps)
          )
        );
        Object.entries(headers).forEach(([key, value]) =>
          supabaseResponse.headers.set(key, value)
        );
      },
    },
  });

  // Refresh the auth token if needed; guest access is allowed across public routes.
  try {
    await supabase.auth.getClaims();
  } catch {
    // Never break page rendering on transient Supabase session refresh failures
  }

  return supabaseResponse;
}
