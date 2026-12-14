import { describe, it, expect, vi } from "vitest";

import {
  canConfirmCreator,
  captureConfirmationResult,
  fetchUserIdentity,
  requestCreatorConfirmation,
} from "@/services/creatorIdentity";

const SERVER = "http://localhost:5000";
const ORCID = "https://orcid.org/0000-0002-1825-0097";

function jsonResponse(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

describe("fetchUserIdentity", () => {
  it("returns the identity of the user", async () => {
    const identity = {
      scheme: "orcid",
      id: ORCID,
      confirmation_methods: ["provider", "server"],
    };
    const fetchMock = vi.fn(() => jsonResponse(200, identity));
    expect(await fetchUserIdentity("tok", SERVER, fetchMock)).toEqual(identity);
    expect(fetchMock).toHaveBeenCalledWith(
      `${SERVER}/identity/me`,
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: "Bearer tok" },
      }),
    );
  });

  it("returns null without an identity or on an older dserver", async () => {
    const none = { scheme: null, id: null, confirmation_methods: [] };
    expect(
      await fetchUserIdentity("tok", SERVER, () => jsonResponse(200, none)),
    ).toBeNull();
    expect(
      await fetchUserIdentity("tok", SERVER, () => jsonResponse(404, {})),
    ).toBeNull();
  });
});

describe("canConfirmCreator", () => {
  const identity = {
    scheme: "orcid",
    id: ORCID,
    confirmation_methods: ["server"],
  };

  it("allows confirming a claim of the user's identity", () => {
    expect(canConfirmCreator({ creator_id: ORCID }, identity)).toBe(true);
  });

  it("refuses other identities, confirmed ones and missing ones", () => {
    expect(canConfirmCreator({ creator_id: "other" }, identity)).toBe(false);
    expect(
      canConfirmCreator(
        { creator_id: ORCID, creator_confirmed_at: 1700000000 },
        identity,
      ),
    ).toBe(false);
    expect(canConfirmCreator({ creator_id: null }, identity)).toBe(false);
    expect(canConfirmCreator({ creator_id: ORCID }, null)).toBe(false);
    expect(canConfirmCreator(null, identity)).toBe(false);
  });
});

describe("requestCreatorConfirmation", () => {
  it("posts to the confirmation route of the dataset", async () => {
    const fetchMock = vi.fn(() =>
      jsonResponse(202, { confirmation_url: "https://example.org/confirm" }),
    );
    const answer = await requestCreatorConfirmation(
      "s3://bucket/abc",
      "tok",
      SERVER,
      "http://localhost:8080/",
      fetchMock,
    );
    expect(answer.confirmation_url).toBe("https://example.org/confirm");
    expect(fetchMock).toHaveBeenCalledWith(
      `${SERVER}/creators/s3/bucket/abc/confirmation`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ return_url: "http://localhost:8080/" }),
      }),
    );
  });

  it("reports the reason dserver gives for refusing", async () => {
    await expect(
      requestCreatorConfirmation("s3://bucket/abc", "tok", SERVER, "/", () =>
        jsonResponse(403, { message: "Not your identity" }),
      ),
    ).rejects.toThrow("Not your identity");
  });
});

describe("captureConfirmationResult", () => {
  it("returns the result and removes it from the URL", () => {
    const history = { replaceState: vi.fn() };
    const location = {
      search: "?creator_confirmation=confirmed&x=1",
      pathname: "/",
      hash: "",
    };
    expect(captureConfirmationResult(location, history)).toBe("confirmed");
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/?x=1");
  });

  it("treats anything else as failed, and nothing as null", () => {
    const history = { replaceState: vi.fn() };
    expect(
      captureConfirmationResult(
        { search: "?creator_confirmation=nope", pathname: "/", hash: "" },
        history,
      ),
    ).toBe("failed");
    expect(
      captureConfirmationResult(
        { search: "", pathname: "/", hash: "" },
        history,
      ),
    ).toBeNull();
  });
});
