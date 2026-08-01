"use client";

/** Small fetch wrapper: JSON in, JSON out, API error messages preserved. */
export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const response = await fetch(path, {
    ...rest,
    headers: {
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
      ...(rest.headers ?? {}),
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });

  const text = await response.text();
  const payload = text ? safeParse(text) : null;

  if (!response.ok) {
    const body = (payload ?? {}) as { error?: unknown; details?: Array<{ field: string; message: string }> };
    const message = typeof body.error === "string" ? body.error : `Request failed (${response.status})`;
    throw new ApiClientError(message, response.status, body.details);
  }

  return payload as T;
}

export class ApiClientError extends Error {
  status: number;
  details?: Array<{ field: string; message: string }>;

  constructor(message: string, status: number, details?: Array<{ field: string; message: string }>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.details?.length) {
      return `${error.message} ${error.details.map((detail) => detail.message).join(" ")}`;
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}
