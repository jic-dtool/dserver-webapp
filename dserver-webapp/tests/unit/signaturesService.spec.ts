import { describe, it, expect, vi } from "vitest";

import {
  canSignAsCreator,
  captureSignatureResult,
  fetchSignatures,
  fetchUserIdentity,
  hasSigned,
  issuedByProvider,
  requestSignature,
  signingMethods,
} from "@/services/signatures";

const SERVER = "http://localhost:5000";
const ORCID = "https://orcid.org/0000-0002-1825-0097";

const SIGNATURE = {
  name: "abc",
  role: "creator",
  scheme: "orcid",
  subject: ORCID,
  issuer: "https://orcid.org",
  signed_at: 1700000000,
};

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
      signing_methods: ["provider", "server"],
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
    const none = { scheme: null, id: null, signing_methods: [] };
    expect(
      await fetchUserIdentity("tok", SERVER, () => jsonResponse(200, none)),
    ).toBeNull();
    expect(
      await fetchUserIdentity("tok", SERVER, () => jsonResponse(404, {})),
    ).toBeNull();
  });
});

describe("fetchSignatures", () => {
  it("gets the signatures of the dataset", async () => {
    const answer = {
      uri: "s3://bucket/abc",
      uuid: "abc",
      creator_scheme: "orcid",
      creator_id: ORCID,
      signatures: [{ ...SIGNATURE, readme_changed: true }],
    };
    const fetchMock = vi.fn(() => jsonResponse(200, answer));
    expect(
      await fetchSignatures("s3://bucket/abc", "tok", SERVER, fetchMock),
    ).toEqual(answer);
    expect(fetchMock).toHaveBeenCalledWith(
      `${SERVER}/signatures/s3/bucket/abc`,
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: "Bearer tok" },
      }),
    );
  });

  it("returns null on an older dserver", async () => {
    expect(
      await fetchSignatures("s3://bucket/abc", "tok", SERVER, () =>
        jsonResponse(404, {}),
      ),
    ).toBeNull();
  });
});

describe("signingMethods", () => {
  it("keeps the methods it knows", () => {
    expect(
      signingMethods({
        scheme: "orcid",
        id: ORCID,
        signing_methods: ["provider", "other", "server"],
      }),
    ).toEqual(["provider", "server"]);
    expect(signingMethods(null)).toEqual([]);
  });
});

describe("hasSigned", () => {
  it("looks for a signature of the identity in the role", () => {
    expect(hasSigned([SIGNATURE], ORCID)).toBe(true);
    expect(hasSigned([SIGNATURE], "other")).toBe(false);
    expect(hasSigned([{ ...SIGNATURE, role: "reviewer" }], ORCID)).toBe(false);
    expect(hasSigned([], ORCID)).toBe(false);
    expect(hasSigned(null, ORCID)).toBe(false);
    expect(hasSigned([SIGNATURE], null)).toBe(false);
  });
});

describe("canSignAsCreator", () => {
  const identity = {
    scheme: "orcid",
    id: ORCID,
    signing_methods: ["server"],
  };

  it("allows the creator the dataset names", () => {
    expect(
      canSignAsCreator(
        { creator_id: ORCID, uploaded_by: "other" },
        [],
        identity,
        "me",
      ),
    ).toBe(true);
  });

  it("allows the uploader of a dataset that names no creator", () => {
    expect(canSignAsCreator({ uploaded_by: "me" }, [], identity, "me")).toBe(
      true,
    );
    expect(canSignAsCreator({ uploaded_by: "other" }, [], identity, "me")).toBe(
      false,
    );
    expect(canSignAsCreator({}, [], identity, null)).toBe(false);
  });

  it("refuses the uploader of a dataset that names somebody else", () => {
    expect(
      canSignAsCreator(
        { creator_id: "other", uploaded_by: "me" },
        [],
        identity,
        "me",
      ),
    ).toBe(false);
  });

  it("refuses who signed already, but not because others signed", () => {
    expect(
      canSignAsCreator({ creator_id: ORCID }, [SIGNATURE], identity, "me"),
    ).toBe(false);
    expect(
      canSignAsCreator(
        { creator_id: ORCID },
        [{ ...SIGNATURE, subject: "other" }],
        identity,
        "me",
      ),
    ).toBe(true);
  });

  it("refuses without an identity, a signing method or a dataset", () => {
    expect(canSignAsCreator({ creator_id: ORCID }, [], null, "me")).toBe(false);
    expect(
      canSignAsCreator(
        { creator_id: ORCID },
        [],
        { ...identity, signing_methods: [] },
        "me",
      ),
    ).toBe(false);
    expect(canSignAsCreator(null, [], identity, "me")).toBe(false);
  });
});

describe("issuedByProvider", () => {
  it("tells the identity provider from a dserver", () => {
    expect(issuedByProvider(SIGNATURE)).toBe(true);
    expect(
      issuedByProvider({ ...SIGNATURE, issuer: "https://orcid.org/" }),
    ).toBe(true);
    expect(
      issuedByProvider({ ...SIGNATURE, issuer: "https://dserver.example.org" }),
    ).toBe(false);
  });
});

describe("requestSignature", () => {
  it("posts to the request route of the dataset", async () => {
    const fetchMock = vi.fn(() =>
      jsonResponse(202, {
        signing_url: "https://example.org/sign",
        signature: null,
      }),
    );
    const answer = await requestSignature(
      "s3://bucket/abc",
      "tok",
      SERVER,
      "http://localhost:8080/",
      "provider",
      fetchMock,
    );
    expect(answer.signing_url).toBe("https://example.org/sign");
    expect(fetchMock).toHaveBeenCalledWith(
      `${SERVER}/signatures/s3/bucket/abc/request`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          method: "provider",
          return_url: "http://localhost:8080/",
          role: "creator",
        }),
      }),
    );
  });

  it("returns the signature dserver made", async () => {
    const answer = await requestSignature(
      "s3://bucket/abc",
      "tok",
      SERVER,
      "/",
      "server",
      () => jsonResponse(200, { signing_url: null, signature: SIGNATURE }),
    );
    expect(answer.signing_url).toBeNull();
    expect(answer.signature).toEqual(SIGNATURE);
  });

  it("reports the reason dserver gives for refusing", async () => {
    await expect(
      requestSignature("s3://bucket/abc", "tok", SERVER, "/", null, () =>
        jsonResponse(403, { message: "Not your identity" }),
      ),
    ).rejects.toThrow("Not your identity");
    await expect(
      requestSignature("s3://bucket/abc", "tok", SERVER, "/", "provider", () =>
        jsonResponse(400, { message: "The provider cannot sign" }),
      ),
    ).rejects.toThrow("The provider cannot sign");
  });
});

describe("captureSignatureResult", () => {
  it("returns the result and removes it from the URL", () => {
    const history = { replaceState: vi.fn() };
    const location = {
      search: "?signature=signed&x=1",
      pathname: "/",
      hash: "",
    };
    expect(captureSignatureResult(location, history)).toBe("signed");
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/?x=1");
  });

  it("treats anything else as failed, and nothing as null", () => {
    const history = { replaceState: vi.fn() };
    expect(
      captureSignatureResult(
        { search: "?signature=nope", pathname: "/", hash: "" },
        history,
      ),
    ).toBe("failed");
    expect(
      captureSignatureResult({ search: "", pathname: "/", hash: "" }, history),
    ).toBeNull();
  });
});
