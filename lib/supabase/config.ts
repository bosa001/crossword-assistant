export interface SupabasePublicConfig {
  url: string;
  key: string;
}

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    "";

  if (!url || !key) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
  } catch {
    return null;
  }

  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  return getSupabasePublicConfig() !== null;
}

export function withIframeCookieOptions<
  T extends {
    sameSite?: "lax" | "strict" | "none" | boolean;
    secure?: boolean;
    partitioned?: boolean;
  },
>(options: T | undefined, isHttps: boolean): T {
  const base = { ...(options ?? {}) } as T;
  if (!isHttps) {
    return base;
  }
  return {
    ...base,
    sameSite: "none",
    secure: true,
    partitioned: true,
  };
}
