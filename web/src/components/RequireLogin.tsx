import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useMe } from "../api/queries";
import { Page } from "./Page";
import { Problem } from "./Problem";

export function RequireLogin({ children }: { children: ReactNode }) {
  const me = useMe();
  const { pathname, search } = useLocation();
  if (me.data) return children;
  if (me.data === null) {
    const next = new URLSearchParams({ next: pathname + search });
    return <Navigate to={`/login?${next}`} replace />;
  }
  return (
    <Page back>{me.isError && <Problem error={me.error} onRetry={() => void me.refetch()} />}</Page>
  );
}
