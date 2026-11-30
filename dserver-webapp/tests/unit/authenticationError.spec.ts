import { describe, it, expect, beforeEach, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

// A rejected token (HTTP 401) on any request returns the user to the
// sign-in screen, handled once in dserverApi + the auth store
// (jic-dtool/dserver-webapp#5).

// dserver-client is loaded after vi.resetModules(), so that the spies act
// on the same DServerClient class that dserverApi instantiates.
function dserverClient() {
  return import("dserver-client");
}

describe("dserverApi — rejected token", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("calls the handler on a 401 and still rethrows", async () => {
    const { DServerClient, AuthenticationError } = await dserverClient();
    const { dserverApi } = await import("@/services/dserverApi");
    dserverApi.setToken("token");
    const handler = vi.fn();
    dserverApi.onAuthenticationError(handler);

    const rejection = new AuthenticationError("expired");
    vi.spyOn(DServerClient.prototype, "getTags").mockRejectedValue(rejection);

    await expect(dserverApi.getTags("s3://bucket/uuid")).rejects.toBe(
      rejection,
    );
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("ignores other errors and successful calls", async () => {
    const { DServerClient, NotFoundError } = await dserverClient();
    const { dserverApi } = await import("@/services/dserverApi");
    dserverApi.setToken("token");
    const handler = vi.fn();
    dserverApi.onAuthenticationError(handler);

    vi.spyOn(DServerClient.prototype, "getTags").mockRejectedValue(
      new NotFoundError("gone"),
    );
    await expect(dserverApi.getTags("s3://bucket/uuid")).rejects.toThrow();

    vi.spyOn(DServerClient.prototype, "getReadme").mockResolvedValue({
      readme: "",
    } as never);
    await dserverApi.getReadme("s3://bucket/uuid");

    expect(handler).not.toHaveBeenCalled();
  });

  it("recognises 401 responses of axios (legacy mongo query)", async () => {
    const { isAuthenticationError } = await import("@/services/dserverApi");
    expect(isAuthenticationError({ response: { status: 401 } })).toBe(true);
    expect(isAuthenticationError({ response: { status: 403 } })).toBe(false);
    expect(isAuthenticationError(null)).toBe(false);
  });
});

describe("Auth store — rejected token", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    setActivePinia(createPinia());
    vi.doMock("@/config", () => ({
      authEnabled: true,
      serverUrl: "http://localhost",
      tokenGeneratorUrl: "http://localhost/auth/token",
      authLogoutUrl: "http://localhost/auth/logout",
    }));
    vi.doMock("axios", () => ({
      default: { post: vi.fn().mockResolvedValue({}), get: vi.fn() },
    }));
  });

  // Unsigned JWT for the user, expiring in an hour.
  function token(sub: string): string {
    const payload = btoa(
      JSON.stringify({ sub, exp: Date.now() / 1000 + 3600 }),
    );
    return `e30.${payload}.sig`;
  }

  it("logs out once when requests are rejected mid-session", async () => {
    const { DServerClient, AuthenticationError } = await dserverClient();
    const { useAuthStore } = await import("@/stores/auth");
    const { dserverApi } = await import("@/services/dserverApi");
    const axios = (await import("axios")).default;

    vi.spyOn(DServerClient.prototype, "getCurrentUser").mockResolvedValue({
      username: "alice",
      is_admin: false,
      search_permissions_on_base_uris: [],
      register_permissions_on_base_uris: [],
    } as never);
    const auth = useAuthStore();
    expect(await auth.login(token("alice"))).toBe(true);
    expect(auth.status).toBe("authenticated");

    vi.spyOn(DServerClient.prototype, "getTags").mockRejectedValue(
      new AuthenticationError("key changed"),
    );
    // Several requests failing at once.
    await Promise.allSettled([
      dserverApi.getTags("s3://bucket/a"),
      dserverApi.getTags("s3://bucket/b"),
    ]);

    expect(auth.status).toBe("unauthenticated");
    expect(auth.token).toBeNull();
    expect(axios.post).toHaveBeenCalledTimes(1); // one logout request
  });

  it("keeps reporting 'not registered' for a 401 during login", async () => {
    const { DServerClient, AuthenticationError } = await dserverClient();
    const { useAuthStore } = await import("@/stores/auth");

    vi.spyOn(DServerClient.prototype, "getCurrentUser").mockRejectedValue(
      new AuthenticationError("unknown user"),
    );
    const auth = useAuthStore();

    expect(await auth.login(token("bob"))).toBe(false);
    expect(auth.status).toBe("unauthorized");
    expect(auth.error?.code).toBe("USER_NOT_REGISTERED");
  });
});
