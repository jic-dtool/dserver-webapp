/**
 * Signatures of datasets.
 *
 * A dataset can name the identity of its creator (e.g. an ORCID iD) when it
 * is frozen, and any number of signatures can be added to a frozen dataset:
 * records in which an identity provider, or a dserver vouching for a login,
 * attests that somebody signed the dataset in a role (see
 * `dtoolcore.signature`). A user signs with the identity they logged in
 * with. If the identity provider signs, the web browser is sent through the
 * provider and comes back to this webapp with `?signature=signed|failed`.
 */

import type { SignatureSummary } from "@/types";

export const SIGNATURE_RESULT_PARAMETER = "signature";

export const ROLE_CREATOR = "creator";

/** "provider": the identity provider signs; "server": dserver vouches. */
export type SigningMethod = "provider" | "server";

/** Identity of the authenticated user (GET /identity/me). */
export interface UserIdentity {
  scheme: string | null;
  id: string | null;
  signing_methods: string[];
}

/** Signature as dserver verified it (GET /signatures/<uri>). */
export interface Signature extends SignatureSummary {
  /** Whether the README differs from the one that was signed, if known. */
  readme_changed?: boolean | null;
  statement?: Record<string, unknown>;
  token?: string;
}

/** Named creator and signatures of a dataset. */
export interface DatasetSignatures {
  uri?: string;
  uuid?: string;
  creator_scheme?: string | null;
  creator_id?: string | null;
  signatures?: Signature[] | null;
}

/** What identifies a dataset and who may sign it. */
export interface SignableDataset {
  creator_id?: string | null;
  uploaded_by?: string | null;
}

/** Answer to a request to sign (POST /signatures/<uri>/request). */
export interface SigningAnswer {
  /** Set if the user has to sign in the web browser. */
  signing_url: string | null;
  /** Set if dserver signed. */
  signature: Signature | null;
}

interface LocationLike {
  search: string;
  pathname: string;
  hash: string;
}

interface HistoryLike {
  replaceState(data: unknown, unused: string, url?: string | null): void;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** s3://bucket/uuid -> s3/bucket/uuid, as dserver expects in URL paths. */
function uriToUrlSuffix(uri: string): string {
  return uri.replace("://", "/").split("/").map(encodeURIComponent).join("/");
}

async function request<T>(
  fetchImpl: FetchLike,
  url: string,
  token: string,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetchImpl(url, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let answer: Record<string, unknown> = {};
  try {
    answer = await response.json();
  } catch {
    // Non-JSON error response
  }
  if (!response.ok) {
    throw new Error((answer.message as string) || `HTTP ${response.status}`);
  }
  return answer as T;
}

/**
 * Return the identity the user logged in with, or null if dserver does not
 * know it (no identity provider, or a dserver without signatures).
 */
export async function fetchUserIdentity(
  token: string,
  serverUrl: string,
  fetchImpl: FetchLike = fetch,
): Promise<UserIdentity | null> {
  try {
    const identity = await request<UserIdentity>(
      fetchImpl,
      `${serverUrl}/identity/me`,
      token,
    );
    if (!identity.id) return null;
    return { ...identity, signing_methods: identity.signing_methods ?? [] };
  } catch {
    return null;
  }
}

/**
 * Return the named creator and the verified signatures of a dataset, or
 * null if dserver does not tell (e.g. a dserver without signatures).
 */
export async function fetchSignatures(
  uri: string,
  token: string,
  serverUrl: string,
  fetchImpl: FetchLike = fetch,
): Promise<DatasetSignatures | null> {
  try {
    return await request<DatasetSignatures>(
      fetchImpl,
      `${serverUrl}/signatures/${uriToUrlSuffix(uri)}`,
      token,
    );
  } catch {
    return null;
  }
}

/** The ways the user can sign: at the identity provider, by dserver. */
export function signingMethods(identity: UserIdentity | null): SigningMethod[] {
  return (identity?.signing_methods ?? []).filter(
    (method): method is SigningMethod =>
      method === "provider" || method === "server",
  );
}

/** The identity signed the dataset in the role. */
export function hasSigned(
  signatures: SignatureSummary[] | null | undefined,
  id: string | null | undefined,
  role: string = ROLE_CREATOR,
): boolean {
  return Boolean(
    id && signatures?.some((s) => s.subject === id && s.role === role),
  );
}

/**
 * The user may sign the dataset as its creator: the dataset names their
 * identity as the creator, or it names no creator and they uploaded it;
 * and they have not signed it yet.
 */
export function canSignAsCreator(
  dataset: SignableDataset | null,
  signatures: SignatureSummary[] | null | undefined,
  identity: UserIdentity | null,
  username: string | null,
): boolean {
  if (!dataset || !identity || !identity.id) return false;
  if (signingMethods(identity).length === 0) return false;
  if (hasSigned(signatures, identity.id)) return false;
  if (dataset.creator_id) return dataset.creator_id === identity.id;
  return Boolean(username && dataset.uploaded_by === username);
}

/**
 * The signature was issued by the identity provider itself (its identities
 * live below the issuer, e.g. https://orcid.org/0000-...), not by a dserver
 * vouching for a login.
 */
export function issuedByProvider(signature: SignatureSummary): boolean {
  const issuer = signature.issuer.replace(/\/+$/, "");
  return issuer !== "" && signature.subject.startsWith(`${issuer}/`);
}

/**
 * Ask dserver for a signature of the user on a dataset. The answer either
 * holds a `signing_url` to send the web browser to (the identity provider
 * signs), or the `signature` dserver made.
 */
export function requestSignature(
  uri: string,
  token: string,
  serverUrl: string,
  returnUrl: string,
  method: SigningMethod | null = null,
  fetchImpl: FetchLike = fetch,
): Promise<SigningAnswer> {
  return request<SigningAnswer>(
    fetchImpl,
    `${serverUrl}/signatures/${uriToUrlSuffix(uri)}/request`,
    token,
    { method, return_url: returnUrl, role: ROLE_CREATOR },
  );
}

/**
 * Return the outcome of signing at the identity provider ("signed" or
 * "failed") and remove it from the URL; null if the web browser is not
 * returning from one.
 */
export function captureSignatureResult(
  location: LocationLike = window.location,
  history: HistoryLike = window.history,
): "signed" | "failed" | null {
  const params = new URLSearchParams(location.search);
  const result = params.get(SIGNATURE_RESULT_PARAMETER);
  if (result === null) {
    return null;
  }
  params.delete(SIGNATURE_RESULT_PARAMETER);
  const query = params.toString();
  history.replaceState(
    null,
    "",
    `${location.pathname}${query ? `?${query}` : ""}${location.hash}`,
  );
  return result === "signed" ? "signed" : "failed";
}
