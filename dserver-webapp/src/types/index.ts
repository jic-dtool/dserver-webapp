// Dataset types
export interface Dataset {
  uuid: string;
  uri: string;
  base_uri: string;
  name: string;
  creator_username: string;
  created_at: number;
  frozen_at: number;
  tags?: string[];
  /** Number of items in the manifest (absent for older registrations). */
  number_of_items?: number | null;
  /** Total size of all items (absent for older registrations). */
  size_in_bytes?: number | null;
  /** Authenticated identity that registered the dataset (server-asserted). */
  uploaded_by?: string | null;
  /** Unix timestamp of the registration. */
  uploaded_at?: number | null;
  /** Kind of identity of the creator the dataset names, e.g. "orcid". */
  creator_scheme?: string | null;
  /** Identity of the named creator, e.g. https://orcid.org/0000-0002-1825-0097. */
  creator_id?: string | null;
  /** Verified signatures of the dataset. */
  signatures?: SignatureSummary[] | null;
}

/** Signature of a dataset, as dserver lists it with the dataset. */
export interface SignatureSummary {
  name: string;
  /** What the signer signed as, e.g. "creator". */
  role: string;
  /** Kind of identity of the signer, e.g. "orcid". */
  scheme: string;
  /** Identity of the signer, e.g. https://orcid.org/0000-0002-1825-0097. */
  subject: string;
  /** Who issued the signature: the identity provider or a dserver. */
  issuer: string;
  /** Unix timestamp of the signature. */
  signed_at: number;
}

export interface ManifestItem {
  relpath: string;
  size_in_bytes: number;
  hash: string;
  utc_timestamp?: number;
}

export interface Manifest {
  dtoolcore_version: string;
  hash_function: string;
  items: Record<string, ManifestItem>;
}

export interface Readme {
  readme: string;
}

export interface Tags {
  tags: string[];
}

export interface Annotations {
  annotations: Record<string, unknown>;
}

// Summary info types
export interface SummaryInfo {
  number_of_datasets: number;
  creator_usernames: string[];
  base_uris: string[];
  tags: string[];
  uploaders?: string[];
  datasets_per_creator: Record<string, number>;
  datasets_per_base_uri: Record<string, number>;
  datasets_per_tag: Record<string, number>;
  datasets_per_uploader?: Record<string, number>;
}

// Server config types
export interface ServerVersions {
  dservercore?: string;
  dserver_search_plugin_mongo?: string;
  dserver_retrieve_plugin_mongo?: string;
  dserver_direct_mongo_plugin?: string;
  dserver_signed_url_plugin?: string;
  dserver_dependency_graph_plugin?: string;
  dserver_notification_plugin?: string;
  [key: string]: string | undefined;
}

export interface ConfigInfo {
  versions: ServerVersions;
}

// Pagination types
export interface PaginationInfo {
  total: number;
  page: number;
  per_page: number;
  pages: number;
}

// Search query types
export interface SearchQuery {
  free_text?: string;
  query?: unknown;
  creator_usernames?: string[];
  base_uris?: string[];
  tags?: string[];
  uploaded_by?: string[];
}

// Resource link type for sign-in page
export interface ResourceLink {
  text: string;
  url: string;
}

// Axios response headers type
export interface ResponseHeaders {
  "x-pagination"?: string;
  [key: string]: string | undefined;
}
