import { beforeEach, describe, expect, it } from "vitest";
import {
  changeAccountPassword,
  claimInitialAccountPassword,
  hashPasswordScrypt,
  loginAccountWithPassword,
  resetServerAuthStoreForTests,
  signupAccountWithPassword,
  verifyPasswordScrypt,
  verifySessionToken,
} from "./serverAuth";

describe("serverAuth password authentication", () => {
  beforeEach(() => {
    resetServerAuthStoreForTests();
  });

  it("hashes passwords with unique scrypt salts and verifies in constant time", () => {
    const hashA = hashPasswordScrypt("StrongPass1!");
    const hashB = hashPasswordScrypt("StrongPass1!");

    expect(hashA).toMatch(/^scrypt:16384:8:1:[a-f0-9]+:[a-f0-9]+$/);
    expect(hashA).not.toEqual(hashB);
    expect(verifyPasswordScrypt("StrongPass1!", hashA)).toBe(true);
    expect(verifyPasswordScrypt("WrongPass1!", hashA)).toBe(false);
  });

  it("registers new users with hashed passwords and rejects duplicate emails or nicknames", () => {
    const signup = signupAccountWithPassword({
      nickname: "CrosswordPro",
      email: "pro@example.com",
      password: "MyPassword9#",
    });

    expect(signup.ok).toBe(true);
    if (!signup.ok) return;
    expect(signup.user.nickname).toBe("CrosswordPro");
    expect(signup.user.dictionaryRole).toBe("user");
    expect(signup.user.isSuperadmin).toBe(false);
    expect(verifySessionToken(signup.token)?.profile.id).toBe(signup.user.id);

    const dupEmail = signupAccountWithPassword({
      nickname: "OtherUser",
      email: "PRO@example.com",
      password: "MyPassword9#",
    });
    expect(dupEmail).toMatchObject({ ok: false, error: "email_taken" });

    const dupNick = signupAccountWithPassword({
      nickname: "crosswordpro",
      email: "other@example.com",
      password: "MyPassword9#",
    });
    expect(dupNick).toMatchObject({ ok: false, error: "nickname_taken" });
  });

  it("grants editor roles and superadmin status automatically to the first user when no users exist yet", () => {
    resetServerAuthStoreForTests({ seeded: false });

    const firstSignup = signupAccountWithPassword({
      nickname: "FounderUser",
      email: "founder@example.com",
      password: "FounderPass1!",
    });
    expect(firstSignup.ok).toBe(true);
    if (!firstSignup.ok) return;
    expect(firstSignup.user.dictionaryRole).toBe("editor");
    expect(firstSignup.user.forumRole).toBe("editor");
    expect(firstSignup.user.isSuperadmin).toBe(true);

    const secondSignup = signupAccountWithPassword({
      nickname: "SecondUser",
      email: "second@example.com",
      password: "SecondPass1!",
    });
    expect(secondSignup.ok).toBe(true);
    if (!secondSignup.ok) return;
    expect(secondSignup.user.dictionaryRole).toBe("user");
    expect(secondSignup.user.forumRole).toBe("user");
    expect(secondSignup.user.isSuperadmin).toBe(false);
  });

  it("verifies passwords on login by email or nickname and rejects wrong passwords", () => {
    signupAccountWithPassword({
      nickname: "GridSolver",
      email: "solver@example.com",
      password: "GridPass2026!",
    });

    const okByEmail = loginAccountWithPassword({
      identifier: "solver@example.com",
      password: "GridPass2026!",
    });
    expect(okByEmail.ok).toBe(true);

    const okByNick = loginAccountWithPassword({
      identifier: "gridsolver",
      password: "GridPass2026!",
    });
    expect(okByNick.ok).toBe(true);

    const wrongPw = loginAccountWithPassword({
      identifier: "solver@example.com",
      password: "WrongPassword1!",
    });
    expect(wrongPw).toMatchObject({ ok: false, error: "invalid_credentials" });

    const unknownUser = loginAccountWithPassword({
      identifier: "nobody@example.com",
      password: "GridPass2026!",
    });
    expect(unknownUser).toMatchObject({
      ok: false,
      error: "invalid_credentials",
    });
  });

  it("requires legacy seeded accounts to claim an initial password once and locks afterwards", () => {
    const firstAttempt = loginAccountWithPassword({
      identifier: "sandi.klemencic@gmail.com",
      password: "AnyPassword1!",
    });
    expect(firstAttempt).toMatchObject({
      ok: false,
      error: "password_setup_required",
      pendingAccount: {
        email: "sandi.klemencic@gmail.com",
        nickname: "sandi.klemencic",
      },
    });

    const claim = claimInitialAccountPassword({
      identifier: "sandi.klemencic@gmail.com",
      newPassword: "SandiNewPass1!",
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) return;
    expect(claim.user.forumRole).toBe("editor");

    // Re-claiming must be blocked once a password hash exists
    const reClaim = claimInitialAccountPassword({
      identifier: "sandi.klemencic@gmail.com",
      newPassword: "HijackPass1!",
    });
    expect(reClaim).toMatchObject({ ok: false, error: "already_claimed" });

    // Login now verifies the claimed password
    const badLogin = loginAccountWithPassword({
      identifier: "sandi.klemencic@gmail.com",
      password: "WrongPassword1!",
    });
    expect(badLogin).toMatchObject({ ok: false, error: "invalid_credentials" });

    const goodLogin = loginAccountWithPassword({
      identifier: "sandi.klemencic",
      password: "SandiNewPass1!",
    });
    expect(goodLogin.ok).toBe(true);
  });

  it("verifies current password on change and rotates session token version", () => {
    const signup = signupAccountWithPassword({
      nickname: "ClueHunter",
      email: "clue@example.com",
      password: "InitialPass1!",
    });
    expect(signup.ok).toBe(true);
    if (!signup.ok) return;

    const oldToken = signup.token;
    expect(verifySessionToken(oldToken)).not.toBeNull();

    const wrongCurrent = changeAccountPassword({
      userId: signup.user.id,
      currentPassword: "WrongCurrent1!",
      newPassword: "UpdatedPass2@",
    });
    expect(wrongCurrent).toMatchObject({
      ok: false,
      error: "invalid_current_password",
    });

    const changed = changeAccountPassword({
      userId: signup.user.id,
      currentPassword: "InitialPass1!",
      newPassword: "UpdatedPass2@",
    });
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;

    // Previous token invalidated on password change
    expect(verifySessionToken(oldToken)).toBeNull();
    expect(verifySessionToken(changed.token)).not.toBeNull();

    const loginOld = loginAccountWithPassword({
      identifier: "clue@example.com",
      password: "InitialPass1!",
    });
    expect(loginOld).toMatchObject({ ok: false, error: "invalid_credentials" });

    const loginNew = loginAccountWithPassword({
      identifier: "clue@example.com",
      password: "UpdatedPass2@",
    });
    expect(loginNew.ok).toBe(true);
  });

  it("rate-limits repeated failed login attempts for the same identifier", () => {
    signupAccountWithPassword({
      nickname: "RateUser",
      email: "rate@example.com",
      password: "ValidPass1!",
    });

    for (let i = 0; i < 10; i++) {
      const attempt = loginAccountWithPassword({
        identifier: "rate@example.com",
        password: "WrongPass1!",
        clientKey: "test-ip",
      });
      expect(attempt).toMatchObject({
        ok: false,
        error: "invalid_credentials",
      });
    }

    const blocked = loginAccountWithPassword({
      identifier: "rate@example.com",
      password: "ValidPass1!",
      clientKey: "test-ip",
    });
    expect(blocked).toMatchObject({ ok: false, error: "rate_limited" });
  });
});
