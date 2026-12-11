import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { statusOf, type Cat, type Me } from "../api/client";
import { useAsk, useCat, useMe, usePublicSettings, useUpdateMe } from "../api/queries";
import { LoginForm } from "../components/LoginForm";
import { Page } from "../components/Page";
import { Problem } from "../components/Problem";
import { Skeleton } from "../components/Skeleton";

export default function AskPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const cat = useCat(id);
  return (
    <Page title={cat.data ? t("ask.title", { name: cat.data.name }) : undefined} back>
      {cat.isPending && <Skeleton shape="lines" />}
      {cat.isError && <Problem error={cat.error} onRetry={() => void cat.refetch()} />}
      {cat.isSuccess && <AskForm cat={cat.data} />}
    </Page>
  );
}

type ErrorKey = "ask.tooMany" | "ask.notPossible" | "ask.failed";

/** Write first, log in and say your name after. */
function AskForm({ cat }: { cat: Cat }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const me = useMe();
  const ask = useAsk(cat.id);
  const updateMe = useUpdateMe();
  const { data: settings } = usePublicSettings();

  const draftKey = `ask:${cat.id}`;
  const [body, setBody] = useState(() => sessionStorage.getItem(draftKey) ?? "");
  const [name, setName] = useState("");
  const [step, setStep] = useState<"write" | "login" | "name">("write");
  const [error, setError] = useState<ErrorKey | null>(null);

  function write(text: string) {
    setBody(text);
    sessionStorage.setItem(draftKey, text);
  }

  function fail(key: ErrorKey) {
    setStep("write");
    setError(key);
  }

  function send(user: Me | null | undefined) {
    setError(null);
    if (!user) return setStep("login");
    if (user.role !== "adopter") return fail("ask.notPossible");
    if (!user.name) return setStep("name");
    ask.mutate(body, {
      onSuccess: (thread) => {
        sessionStorage.removeItem(draftKey);
        void navigate(`/threads/${thread.id}`, { replace: true });
      },
      onError: (problem) => {
        const status = statusOf(problem);
        if (status === 401) setStep("login");
        else if (status === 429) fail("ask.tooMany");
        else if (status === 404) fail("ask.notPossible");
        else fail("ask.failed");
      },
    });
  }

  function submitQuestion(event: FormEvent) {
    event.preventDefault();
    if (body.trim()) send(me.data);
  }

  function submitName(event: FormEvent) {
    event.preventDefault();
    updateMe.mutate({ name }, { onSuccess: send, onError: () => fail("ask.failed") });
  }

  if (step === "login") {
    return (
      <div className="stack">
        <h1>{t("ask.loginTitle")}</h1>
        <LoginForm onDone={send} />
      </div>
    );
  }

  if (step === "name") {
    return (
      <form className="stack" onSubmit={submitName}>
        <h1>{t("ask.nameTitle")}</h1>
        <label className="field">
          {t("ask.name")}
          <input
            autoComplete="name"
            required
            pattern=".*\S.*"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button className="button" disabled={updateMe.isPending || ask.isPending}>
          {t("ask.nameSave")}
        </button>
      </form>
    );
  }

  return (
    <form className="stack" onSubmit={submitQuestion}>
      <h1>{t("ask.title", { name: cat.name })}</h1>
      <label className="field">
        {t("ask.label")}
        <textarea required maxLength={1000} value={body} onChange={(e) => write(e.target.value)} />
      </label>
      <p className="soft">{t("ask.hint", { name: cat.name, org: settings?.org_name })}</p>
      {settings?.privacy_url && (
        <p>
          <a className="link" href={settings.privacy_url}>
            {t("ask.privacy")}
          </a>
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {t(error)}
        </p>
      )}
      <button className="button" disabled={ask.isPending || me.isPending}>
        {t("ask.send")}
      </button>
    </form>
  );
}
