import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { getSupabasePublicConfig, withIframeCookieOptions } from "./config";

export async function createClient() {
  const config = getSupabasePublicConfig();
  if (!config) {
    throw new Error(
      "Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) are not configured."
    );
  }

  const cookieStore = await cookies();
  const headerStore = await headers();
  const forwardedProto =
    headerStore.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase() ??
    "";
  const host = headerStore.get("host")?.toLowerCase() ?? "";
  const isHttps =
    forwardedProto === "https" ||
    (!host.startsWith("localhost") &&
      !host.startsWith("127.0.0.1") &&
      process.env.APP_URL?.startsWith("https://") === true);

  return createServerClient(config.url, config.key, {
    cookies: {
      encode: "tokens-only",
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(
              name,
              value,
              withIframeCookieOptions(options, isHttps)
            )
          );
        } catch {
          // The `setAll` method was called from a Server Component.
          // This can be ignored if Proxy is refreshing user sessions.
        }
      },
    },
  });
}
