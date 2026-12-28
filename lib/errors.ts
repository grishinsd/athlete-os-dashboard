/** A failed data request, with the PostgREST / Postgres error code when one exists. */
export class DataError extends Error {
  readonly code: string | null;

  constructor(message: string, code: string | null = null, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DataError";
    this.code = code;
  }
}

type ErrorLike = { message?: unknown; code?: unknown };

function isErrorLike(value: unknown): value is ErrorLike {
  return typeof value === "object" && value !== null;
}

/** Wraps a Supabase error in a `DataError` that keeps its code and shows `fallback` to the athlete. */
export function toDataError(error: unknown, fallback: string): DataError {
  if (error instanceof DataError) {
    return error;
  }
  const code = isErrorLike(error) && typeof error.code === "string" ? error.code : null;
  const detail = isErrorLike(error) && typeof error.message === "string" ? error.message : "";
  if (/failed to fetch|network|fetch failed/i.test(detail)) {
    return new DataError("Could not reach the server. Check your connection and try again.", code, {
      cause: error,
    });
  }
  return new DataError(fallback, code, { cause: error });
}

/** True when the request failed because a table, column or function is not in the live schema. */
export function isMissingSchema(error: unknown): boolean {
  const code = error instanceof DataError ? error.code : isErrorLike(error) ? error.code : null;
  return code === "42703" || code === "42P01" || code === "PGRST205" || code === "PGRST204" || code === "PGRST200";
}

export function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong. Try again.";
}
