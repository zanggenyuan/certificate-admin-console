import type { Actor } from "../actors";
import type {
  BulkIssueResponse,
  CertificateDetail,
  Course,
  IssuancePreview,
  ListQuery,
  ListResponse,
  MeResponse,
} from "./types";

export interface ApiErrorBody {
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

/** Error thrown by the API client. `kind` drives UI treatment. */
export class ApiError extends Error {
  readonly status: number; // 0 = network failure
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly kind: "unauthorized" | "network" | "http";

  constructor(status: number, body: ApiErrorBody | undefined, kind: ApiError["kind"]) {
    super(body?.message ?? (status === 0 ? "Network error" : `HTTP ${status}`));
    this.name = "ApiError";
    this.status = status;
    this.code = body?.error ?? (kind === "network" ? "network_error" : "http_error");
    this.details = body?.details;
    this.kind = kind;
  }
}

export class NetworkError extends ApiError {
  constructor(message: string) {
    super(0, undefined, "network");
    this.message = message;
  }
}

let actor: Actor | null = null;

/** Set (or clear) the actor whose token is attached to every request. */
export function setActor(next: Actor | null): void {
  actor = next;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") qs.set(key, String(value));
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

function headers(extra?: Record<string, string>): Headers {
  const h = new Headers(extra ?? {});
  h.set("Accept", "application/json");
  if (actor) h.set("X-Actor-Token", actor.token);
  return h;
}

async function parseError(res: Response): Promise<ApiError> {
  let body: ApiErrorBody | undefined;
  try {
    body = (await res.json()) as ApiErrorBody;
  } catch {
    body = undefined;
  }
  // A 5xx with no JSON envelope is what a dev proxy returns when the API is down.
  const unreachable = res.status >= 500 && body === undefined;
  return new ApiError(
    res.status,
    body ?? { error: "api_unreachable", message: "The API is unreachable. Check that the backend is running." },
    res.status === 401 ? "unauthorized" : unreachable ? "network" : "http",
  );
}

async function getJson<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { headers: headers() });
  } catch (e) {
    throw new NetworkError(e instanceof Error ? e.message : "Network error");
  }
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}

async function postJson<T>(path: string, body: unknown, extra?: Record<string, string>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json", ...extra }),
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new NetworkError(e instanceof Error ? e.message : "Network error");
  }
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}

export const api = {
  health: () => getJson<{ status: string }>("/health"),
  me: () => getJson<MeResponse>("/me"),
  courses: () => getJson<{ items: Course[] }>("/courses"),
  issuancePreview: (courseId: number) => getJson<IssuancePreview>(`/courses/${courseId}/issuance-preview`),

  certificates(query: ListQuery): Promise<ListResponse> {
    return getJson<ListResponse>(
      "/certificates" +
        buildQuery({
          search: query.search,
          courseId: query.courseId,
          status: query.status,
          sortBy: query.sortBy,
          order: query.order,
          page: query.page,
          pageSize: query.pageSize,
        }),
    );
  },

  certificate: (id: number) => getJson<{ certificate: CertificateDetail }>(`/certificates/${id}`),

  revoke: (id: number, reason: string) =>
    postJson<{ certificate: CertificateDetail; alreadyRevoked: boolean }>(
      `/certificates/${id}/revoke`,
      reason ? { reason } : {},
    ),

  bulkIssue: (courseId: number, idempotencyKey: string) =>
    postJson<BulkIssueResponse>(
      "/certificates/bulk-issue",
      { courseId },
      { "X-Idempotency-Key": idempotencyKey },
    ),

  /** CSV download via fetch → blob (custom auth header rules out a plain link). */
  async exportCsv(query: Omit<ListQuery, "page" | "pageSize">): Promise<Blob> {
    const path =
      "/certificates/export.csv" +
      buildQuery({
        search: query.search,
        courseId: query.courseId,
        status: query.status,
        sortBy: query.sortBy,
        order: query.order,
      });
    let res: Response;
    try {
      res = await fetch(`/api${path}`, { headers: headers() });
    } catch (e) {
      throw new NetworkError(e instanceof Error ? e.message : "Network error");
    }
    if (!res.ok) throw await parseError(res);
    return await res.blob();
  },
};

export function errorLabel(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === "unauthorized") return `Unauthorized (401): ${err.message}`;
    if (err.kind === "network") return `API unreachable: ${err.message}`;
    return `${err.message} (${err.code})`;
  }
  return err instanceof Error ? err.message : String(err);
}
