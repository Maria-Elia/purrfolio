import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { isKeeper, useMe } from "../api/queries";
import NotFoundPage from "../pages/NotFoundPage";
import { Page } from "./Page";
import { Problem } from "./Problem";
import { Skeleton } from "./Skeleton";

/** `keeper`: for rescuers and admins only. */
export function RequireLogin({
  children,
  keeper = false,
}: {
  children: ReactNode;
  keeper?: boolean;
}) {
  const me = useMe();
  const { pathname, search } = useLocation();
  if (me.data) return keeper && !isKeeper(me.data) ? <NotFoundPage /> : children;
  if (me.data === null) {
    const next = new URLSearchParams({ next: pathname + search });
    return <Navigate to={`/login?${next}`} replace />;
  }
  return (
    <Page back>
      {me.isPending && <Skeleton shape="lines" />}
      {me.isError && <Problem error={me.error} onRetry={() => void me.refetch()} />}
    </Page>
  );
}
