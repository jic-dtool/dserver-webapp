/**
 * Identity of the creator of a dataset.
 *
 * A dataset can name the identity of its creator (e.g. an ORCID iD), and
 * carry a confirmation of it signed by the identity provider or by dserver
 * (see `dtoolcore.identity`). A user who logged in with the identity a
 * dataset names can confirm it. If the identity provider signs, the web
 * browser is sent through the provider and comes back to this webapp with
 * `?creator_confirmation=confirmed|failed`.
 */

export const CONFIRMATION_RESULT_PARAMETER = "creator_confirmation";

/** Identity of the authenticated user (GET /identity/me). */
export interface UserIdentity {
  scheme: string | null;
  id: string | null;
  /** "provider": the identity provider signs; "server": dserver vouches. */
  confirmation_methods: string[];
}

/** Creator identity of a dataset, as dserver indexes it. */
export interface CreatorIdentity {
  creator_scheme?: string | null;
  creator_id?: string | null;
  creator_set_at?: number | null;
  creator_confirmed_at?: number | null;
  creator_confirmation_issuer?: string | null;
}

export interface CreatorConfirmation extends CreatorIdentity {
  /** Set if the user has to confirm in the web browser. */
  confirmation_url?: string | null;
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
 * know it (no identity provider, or a dserver without creator identities).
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
    return identity.id ? identity : null;
  } catch {
    return null;
  }
}

/** The user may confirm the creator: it is a claim, of their identity. */
export function canConfirmCreator(
  dataset: CreatorIdentity | null,
  identity: UserIdentity | null,
): boolean {
  return Boolean(
    dataset &&
    identity &&
    dataset.creator_id &&
    !dataset.creator_confirmed_at &&
    dataset.creator_id === identity.id &&
    identity.confirmation_methods.length > 0,
  );
}

/**
 * Ask dserver to confirm that the user is the creator of a dataset. The
 * answer either holds a `confirmation_url` to send the web browser to, or
 * the identity as confirmed by dserver.
 */
export function requestCreatorConfirmation(
  uri: string,
  token: string,
  serverUrl: string,
  returnUrl: string,
  fetchImpl: FetchLike = fetch,
): Promise<CreatorConfirmation> {
  return request<CreatorConfirmation>(
    fetchImpl,
    `${serverUrl}/creators/${uriToUrlSuffix(uri)}/confirmation`,
    token,
    { return_url: returnUrl },
  );
}

/**
 * Return the outcome of a confirmation at the identity provider
 * ("confirmed" or "failed") and remove it from the URL; null if the web
 * browser is not returning from one.
 */
export function captureConfirmationResult(
  location: LocationLike = window.location,
  history: HistoryLike = window.history,
): "confirmed" | "failed" | null {
  const params = new URLSearchParams(location.search);
  const result = params.get(CONFIRMATION_RESULT_PARAMETER);
  if (result === null) {
    return null;
  }
  params.delete(CONFIRMATION_RESULT_PARAMETER);
  const query = params.toString();
  history.replaceState(
    null,
    "",
    `${location.pathname}${query ? `?${query}` : ""}${location.hash}`,
  );
  return result === "confirmed" ? "confirmed" : "failed";
}
