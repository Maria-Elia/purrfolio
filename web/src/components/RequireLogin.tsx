import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { isKeeper, isStaff, useMe } from "../api/queries";
import NotFoundPage from "../pages/NotFoundPage";
import { Loading } from "./Loading";
import { Page } from "./Page";
import { Skeleton } from "./Skeleton";

/** `only`: for rescuers and admins ("keeper"), or for admins ("staff"). */
export function RequireLogin({
  children,
  only,
}: {
  children: ReactNode;
  only?: "keeper" | "staff";
}) {
  const me = useMe();
  const { pathname, search } = useLocation();
  if (me.data) {
    const allowed = only === "staff" ? isStaff(me.data) : only !== "keeper" || isKeeper(me.data);
    return allowed ? children : <NotFoundPage />;
  }
  if (me.data === null) {
    const next = new URLSearchParams({ next: pathname + search });
    return <Navigate to={`/login?${next}`} replace />;
  }
  return (
    <Page back>
      <Loading query={me} outline={<Skeleton shape="lines" />} />
    </Page>
  );
}
