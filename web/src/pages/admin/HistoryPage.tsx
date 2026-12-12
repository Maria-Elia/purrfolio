import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { useStaffCat } from "../../api/queries";
import { History } from "../../components/History";
import { Loading } from "../../components/Loading";
import { Page } from "../../components/Page";
import { Skeleton } from "../../components/Skeleton";

/** All changes. */
export function HistoryPage() {
  const { t } = useTranslation();
  return (
    <Page title={t("history.title")} back>
      <h1>{t("history.title")}</h1>
      <History linked />
    </Page>
  );
}

/** The changes of one cat. */
export function CatHistoryPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const cat = useStaffCat(id);
  const title = cat.data && t("history.of", { name: cat.data.name ?? t("my.noName") });
  return (
    <Page title={title} back>
      <Loading query={cat} outline={<Skeleton shape="lines" />} />
      {cat.data && (
        <>
          <h1>{title}</h1>
          <History filter={{ entity: "cat", entity_id: id }} linked={false} />
        </>
      )}
    </Page>
  );
}
