/**
 * DServer API Service
 *
 * This module provides a singleton instance of DServerClient configured
 * for use throughout the webapp. It wraps the dserver-client-js library.
 */

import { DServerClient } from "dserver-client";
import { serverUrl } from "@/config";
import type {
  DatasetEntry,
  SearchQuery,
  PaginationParams,
  PaginatedResponse,
  ServerVersions,
  TagsResponse,
  AnnotationsResponse,
  ReadmeResponse,
  ManifestResponse,
  SummaryInfo,
  UserWithPermissions,
  DServerError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ItemSignedURLResponse,
  UserInfo,
  UserRequest,
  BaseURIInfo,
  GraphDatasetEntry,
} from "dserver-client";

// Re-export types for convenience
export type {
  DatasetEntry,
  SearchQuery,
  PaginationParams,
  PaginatedResponse,
  ServerVersions,
  TagsResponse,
  AnnotationsResponse,
  ReadmeResponse,
  ManifestResponse,
  SummaryInfo,
  UserWithPermissions,
  DServerError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ItemSignedURLResponse,
  UserInfo,
  UserRequest,
  BaseURIInfo,
  GraphDatasetEntry,
};

// Re-export error classes
export {
  DServerError as DServerErrorClass,
  AuthenticationError as AuthenticationErrorClass,
  AuthorizationError as AuthorizationErrorClass,
  NotFoundError as NotFoundErrorClass,
} from "dserver-client";

/**
 * True if the error means the server rejected the token (HTTP 401).
 *
 * Works for errors of dserver-client (AuthenticationError) and of axios
 * (legacy mongo query).
 */
export function isAuthenticationError(error: unknown): boolean {
  const err = error as {
    status?: number;
    response?: { status?: number };
    name?: string;
  } | null;
  if (!err) return false;
  const status = err.status || err.response?.status;
  return status === 401 || err.name === "AuthenticationError";
}

/**
 * DServer API wrapper class
 * Provides methods matching the webapp's current usage patterns
 */
class DServerApi {
  private client: DServerClient | null = null;
  private baseUrl: string;
  private authenticationErrorHandler: (() => void) | null = null;

  constructor() {
    this.baseUrl = serverUrl;
  }

  /**
   * Initialize or update the client with a token
   */
  setToken(token: string): void {
    if (!this.client) {
      this.client = new DServerClient({
        baseUrl: this.baseUrl,
        token,
      });
    } else {
      this.client.setToken(token);
    }
  }

  /**
   * Register the handler called whenever the server rejects the token
   * (HTTP 401) on any request, e.g. because the token expired, the signing
   * key changed or the user was removed. The error is still thrown to the
   * caller afterwards.
   */
  onAuthenticationError(handler: (() => void) | null): void {
    this.authenticationErrorHandler = handler;
  }

  /**
   * Get the current base URL
   */
  getBaseUrl(): string {
    return this.baseUrl;
  }

  /**
   * Ensure client is initialized
   */
  private ensureClient(): DServerClient {
    if (!this.client) {
      throw new Error("DServer client not initialized. Call setToken() first.");
    }
    return this.withAuthenticationErrorHandling(this.client);
  }

  /**
   * Return the client with every async method reporting a rejected token
   * to the handler of onAuthenticationError, so that no caller has to.
   */
  private withAuthenticationErrorHandling(
    client: DServerClient,
  ): DServerClient {
    return new Proxy(client, {
      get: (target, property, receiver) => {
        const value: unknown = Reflect.get(target, property, receiver);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          const result: unknown = value.apply(target, args);
          if (!(result instanceof Promise)) return result;
          return result.catch((error: unknown) => {
            if (isAuthenticationError(error)) {
              this.authenticationErrorHandler?.();
            }
            throw error;
          });
        };
      },
    });
  }

  // =========================================================================
  // Config & Health
  // =========================================================================

  async getServerVersions(): Promise<ServerVersions> {
    return this.ensureClient().getServerVersions();
  }

  async checkHealth(): Promise<{ status: string }> {
    return this.ensureClient().checkHealth();
  }

  // =========================================================================
  // Search & Summary
  // =========================================================================

  async searchDatasets(
    query: SearchQuery,
    pagination?: PaginationParams,
  ): Promise<PaginatedResponse<DatasetEntry>> {
    return this.ensureClient().searchDatasets(query, pagination);
  }

  async getUserSummary(username: string): Promise<SummaryInfo> {
    return this.ensureClient().getUserSummary(username);
  }

  async getMe(): Promise<UserWithPermissions> {
    return this.ensureClient().getMe();
  }

  async getMySummary(): Promise<SummaryInfo> {
    return this.ensureClient().getMySummary();
  }

  // =========================================================================
  // Dataset Details
  // =========================================================================

  async getManifest(uri: string): Promise<ManifestResponse> {
    return this.ensureClient().getManifest(uri);
  }

  async getReadme(uri: string): Promise<ReadmeResponse> {
    return this.ensureClient().getReadme(uri);
  }

  // =========================================================================
  // Tags
  // =========================================================================

  async getTags(uri: string): Promise<TagsResponse> {
    return this.ensureClient().getTags(uri);
  }

  async setTags(uri: string, tags: string[]): Promise<TagsResponse> {
    return this.ensureClient().setTags(uri, tags);
  }

  async addTag(uri: string, tag: string): Promise<TagsResponse> {
    return this.ensureClient().addTag(uri, tag);
  }

  async removeTag(uri: string, tag: string): Promise<TagsResponse> {
    return this.ensureClient().removeTag(uri, tag);
  }

  // =========================================================================
  // Annotations
  // =========================================================================

  async getAnnotations(uri: string): Promise<AnnotationsResponse> {
    return this.ensureClient().getAnnotations(uri);
  }

  async setAnnotations(
    uri: string,
    annotations: Record<string, unknown>,
  ): Promise<AnnotationsResponse> {
    return this.ensureClient().setAnnotations(uri, annotations);
  }

  async setAnnotation(
    uri: string,
    name: string,
    value: unknown,
  ): Promise<AnnotationsResponse> {
    return this.ensureClient().setAnnotation(uri, name, value);
  }

  async deleteAnnotation(
    uri: string,
    name: string,
  ): Promise<AnnotationsResponse> {
    return this.ensureClient().deleteAnnotation(uri, name);
  }

  // =========================================================================
  // README
  // =========================================================================

  async setReadme(uri: string, content: string): Promise<ReadmeResponse> {
    return this.ensureClient().setReadme(uri, content);
  }

  // =========================================================================
  // Signed URLs
  // =========================================================================

  async getItemSignedUrl(
    uri: string,
    identifier: string,
  ): Promise<ItemSignedURLResponse> {
    return this.ensureClient().getItemSignedUrl(uri, identifier);
  }

  // =========================================================================
  // User Management (Admin only)
  // =========================================================================

  async getCurrentUser(): Promise<UserInfo> {
    return this.ensureClient().getCurrentUser();
  }

  async listUsers(): Promise<UserInfo[]> {
    return this.ensureClient().listUsers();
  }

  async getUser(username: string): Promise<UserInfo> {
    return this.ensureClient().getUser(username);
  }

  async createUser(username: string, options?: UserRequest): Promise<UserInfo> {
    return this.ensureClient().createUser(username, options);
  }

  async deleteUser(username: string): Promise<void> {
    return this.ensureClient().deleteUser(username);
  }

  async updateUserAdmin(username: string, isAdmin: boolean): Promise<UserInfo> {
    return this.ensureClient().updateUserAdmin(username, isAdmin);
  }

  async updateUser(
    username: string,
    updates: { is_admin?: boolean; display_name?: string | null },
  ): Promise<UserInfo> {
    return this.ensureClient().updateUser(username, updates);
  }

  // =========================================================================
  // Base URI Management (Admin only)
  // =========================================================================

  async listBaseURIs(): Promise<BaseURIInfo[]> {
    return this.ensureClient().listBaseURIs();
  }

  async getBaseURI(baseUri: string): Promise<BaseURIInfo> {
    return this.ensureClient().getBaseURI(baseUri);
  }

  async createBaseURI(baseUri: string): Promise<BaseURIInfo> {
    return this.ensureClient().createBaseURI(baseUri);
  }

  async deleteBaseURI(baseUri: string): Promise<void> {
    return this.ensureClient().deleteBaseURI(baseUri);
  }

  async grantSearchPermission(
    username: string,
    baseUri: string,
  ): Promise<UserInfo> {
    return this.ensureClient().grantSearchPermission(username, baseUri);
  }

  async revokeSearchPermission(
    username: string,
    baseUri: string,
  ): Promise<UserInfo> {
    return this.ensureClient().revokeSearchPermission(username, baseUri);
  }

  async grantRegisterPermission(
    username: string,
    baseUri: string,
  ): Promise<UserInfo> {
    return this.ensureClient().grantRegisterPermission(username, baseUri);
  }

  async revokeRegisterPermission(
    username: string,
    baseUri: string,
  ): Promise<UserInfo> {
    return this.ensureClient().revokeRegisterPermission(username, baseUri);
  }

  // =========================================================================
  // Dependency Graph (requires dserver-dependency-graph-plugin)
  // =========================================================================

  async getDependencyGraph(
    uuid: string,
    dependencyKeys?: string[],
  ): Promise<GraphDatasetEntry[]> {
    return this.ensureClient().getDependencyGraph(uuid, dependencyKeys);
  }
}

// Export singleton instance
export const dserverApi = new DServerApi();

// Export the class for testing purposes
export { DServerApi };
