import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { LoginForm } from "../components/LoginForm";
import { Page } from "../components/Page";
import { safeNext } from "../lib/nextPath";

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (
    <Page title={t("login.title")} back>
      <div className="stack">
        <h1>{t("login.title")}</h1>
        <LoginForm onDone={() => void navigate(safeNext(params.get("next")), { replace: true })} />
      </div>
    </Page>
  );
}
