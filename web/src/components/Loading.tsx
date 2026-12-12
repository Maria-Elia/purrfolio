import { useState, type ReactNode } from "react";
import { Problem } from "./Problem";

/** Long enough to see that something was tried, even if it fails at once. */
const MIN_BUSY_MS = 700;

interface Query {
  data: unknown;
  error: unknown;
  refetch: () => Promise<unknown>;
}

/** Stands in for what a query loads: `outline` at first, then a problem if there was one. */
export function Loading({ query, outline }: { query: Query; outline: ReactNode }) {
  // A query forgets its error as soon as it is tried again.
  const [failed, setFailed] = useState<{ error: unknown; busy: boolean } | null>(null);

  if (query.data !== undefined) return null;
  const error = query.error ?? failed?.error;
  if (!error) return outline;

  async function retry() {
    setFailed({ error, busy: true });
    await Promise.all([
      query.refetch(),
      new Promise((resolve) => setTimeout(resolve, MIN_BUSY_MS)),
    ]);
    setFailed({ error, busy: false });
  }

  return (
    <Problem
      error={error}
      busy={failed?.busy}
      again={failed !== null}
      onRetry={() => void retry()}
    />
  );
}
