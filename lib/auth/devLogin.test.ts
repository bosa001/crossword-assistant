import { describe, expect, it } from "vitest";
import {
  TEMP_DEV_PASSWORDLESS_LOGIN,
  buildDevUserFromEmail,
  isValidEmail,
} from "./devLogin";

describe("devLogin", () => {
  it("disables temporary passwordless login flag now that password auth is restored", () => {
    expect(TEMP_DEV_PASSWORDLESS_LOGIN).toBe(false);
  });

  it("validates email addresses strictly", () => {
    expect(isValidEmail("user@example.com")).toBe(true);
    expect(isValidEmail("  sandi.klemencic@gmail.com  ")).toBe(true);
    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail("   ")).toBe(false);
    expect(isValidEmail("Sam_WordNerd")).toBe(false);
    expect(isValidEmail("missing-domain@")).toBe(false);
    expect(isValidEmail("@example.com")).toBe(false);
    expect(isValidEmail("user@domain")).toBe(false);
    expect(isValidEmail("user name@example.com")).toBe(false);
  });

  it("builds a standard mock user profile from a regular email", () => {
    const profile = buildDevUserFromEmail("  reader.tester@example.com ");
    expect(profile).toEqual({
      id: "mock-reader.tester@example.com",
      nickname: "reader.tester",
      email: "reader.tester@example.com",
      defaultLanguageCode: "en",
      planTier: "free",
      dictionaryRole: "user",
      forumRole: "user",
      isSuperadmin: false,
    });
  });

  it("assigns editor status in both dictionary and forum roles for sandi.klemencic", () => {
    const profile = buildDevUserFromEmail("  sandi.klemencic@gmail.com ");
    expect(profile).toEqual({
      id: "mock-sandi.klemencic@gmail.com",
      nickname: "sandi.klemencic",
      email: "sandi.klemencic@gmail.com",
      defaultLanguageCode: "en",
      planTier: "free",
      dictionaryRole: "editor",
      forumRole: "editor",
      isSuperadmin: false,
    });
  });

  it("grants admin and superadmin dev roles when email local-part includes admin", () => {
    const profile = buildDevUserFromEmail("Admin.Tester@example.com");
    expect(profile.nickname).toBe("Admin.Tester");
    expect(profile.dictionaryRole).toBe("admin");
    expect(profile.forumRole).toBe("admin");
    expect(profile.isSuperadmin).toBe(true);
  });
});
