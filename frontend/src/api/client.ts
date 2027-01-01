import createClient from "openapi-fetch";
import type { paths } from "./schema";

export const api = createClient<paths>({ baseUrl: "" });

const NETWORK_MESSAGE = "Không kết nối được tới server Bibi";

export class ApiError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown> | null;
  readonly status: number;

  constructor(code: string, message: string, details: Record<string, unknown> | null, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.details = details;
    this.status = status;
  }
}

interface ErrorBody {
  code: string;
  message: string;
  details: Record<string, unknown> | null;
}

function isErrorBody(value: unknown): value is ErrorBody {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return (
    typeof body.code === "string" &&
    typeof body.message === "string" &&
    "details" in body &&
    (body.details === null || typeof body.details === "object")
  );
}

// Errors that are not our own JSON, such as Vite's proxy answering while the backend is off, count as no connection.
export async function unwrap<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result: { data?: T; error?: unknown; response: Response };
  try {
    result = await request;
  } catch {
    throw new ApiError("network", NETWORK_MESSAGE, null, 0);
  }
  const { data, error, response } = result;
  if (error !== undefined || !response.ok) {
    if (isErrorBody(error)) {
      throw new ApiError(error.code, error.message, error.details, response.status);
    }
    throw new ApiError("network", NETWORK_MESSAGE, null, 0);
  }
  return data as T;
}

export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Có lỗi không xác định.";
}
