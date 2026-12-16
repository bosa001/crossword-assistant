import { afterEach, describe, expect, it } from "vitest";
import {
  getSupabasePublicConfig,
  isSupabaseConfigured,
  withIframeCookieOptions,
} from "./config";

const ORIGINAL_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ORIGINAL_PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const ORIGINAL_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function restoreSupabaseEnv() {
  if (ORIGINAL_URL === undefined) {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  } else {
    process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGINAL_URL;
  }

  if (ORIGINAL_PUBLISHABLE === undefined) {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  } else {
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = ORIGINAL_PUBLISHABLE;
  }

  if (ORIGINAL_ANON === undefined) {
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  } else {
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = ORIGINAL_ANON;
  }
}

describe("supabase public config & iframe cookie helpers", () => {
  afterEach(() => {
    restoreSupabaseEnv();
  });

  it("returns null when URL or key env vars are missing", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    expect(getSupabasePublicConfig()).toBeNull();
    expect(isSupabaseConfigured()).toBe(false);

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    expect(getSupabasePublicConfig()).toBeNull();
  });

  it("accepts publishable key and falls back to anon key", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = " https://example.supabase.co ";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_123";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_anon_fallback";

    expect(getSupabasePublicConfig()).toEqual({
      url: "https://example.supabase.co",
      key: "sb_publishable_123",
    });
    expect(isSupabaseConfigured()).toBe(true);

    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    expect(getSupabasePublicConfig()).toEqual({
      url: "https://example.supabase.co",
      key: "sb_anon_fallback",
    });
  });

  it("rejects malformed or non-HTTP(S) Supabase URLs", () => {
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_123";

    process.env.NEXT_PUBLIC_SUPABASE_URL = "not-a-valid-url";
    expect(getSupabasePublicConfig()).toBeNull();

    process.env.NEXT_PUBLIC_SUPABASE_URL = "ftp://example.supabase.co";
    expect(getSupabasePublicConfig()).toBeNull();
  });

  it("upgrades cookie attributes to SameSite=None; Secure; Partitioned on HTTPS only", () => {
    const httpOpts = withIframeCookieOptions(
      { path: "/", sameSite: "lax" as const, secure: false },
      false
    );
    expect(httpOpts).toEqual({ path: "/", sameSite: "lax", secure: false });

    const httpsOpts = withIframeCookieOptions(
      { path: "/", sameSite: "lax" as const, secure: false },
      true
    );
    expect(httpsOpts).toEqual({
      path: "/",
      sameSite: "none",
      secure: true,
      partitioned: true,
    });
  });
});
