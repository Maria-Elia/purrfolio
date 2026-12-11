import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { statusOf, type Me } from "../api/client";
import { useRequestCode, useVerifyCode } from "../api/queries";

function errorKey(error: unknown) {
  const status = statusOf(error);
  if (status === 429) return "login.tooMany";
  if (status === 400) return "login.wrongCode";
  return "login.failed";
}

/** Email address first, then the code from the email. */
export function LoginForm({ onDone }: { onDone: (me: Me) => void }) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const requestCode = useRequestCode();
  const verifyCode = useVerifyCode();

  function sendCode(event: FormEvent) {
    event.preventDefault();
    verifyCode.reset();
    requestCode.mutate(email.trim(), { onSuccess: () => setSent(true) });
  }

  function verify(event: FormEvent) {
    event.preventDefault();
    verifyCode.mutate({ email: email.trim(), code }, { onSuccess: onDone });
  }

  function changeEmail() {
    setSent(false);
    setCode("");
    requestCode.reset();
  }

  if (!sent) {
    return (
      <form className="stack" onSubmit={sendCode}>
        <p>{t("login.intro")}</p>
        <label className="field">
          {t("login.email")}
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {requestCode.isError && (
          <p className="error" role="alert">
            {t(errorKey(requestCode.error))}
          </p>
        )}
        <button className="button" disabled={requestCode.isPending}>
          {t("login.sendCode")}
        </button>
      </form>
    );
  }

  return (
    <form className="stack" onSubmit={verify}>
      <p role="status">{t("login.codeSent", { email: email.trim() })}</p>
      <label className="field">
        {t("login.code")}
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </label>
      {verifyCode.isError && (
        <p className="error" role="alert">
          {t(errorKey(verifyCode.error))}
        </p>
      )}
      <button className="button" disabled={verifyCode.isPending}>
        {t("login.verify")}
      </button>
      <button type="button" className="button-quiet" onClick={changeEmail}>
        {t("login.otherEmail")}
      </button>
    </form>
  );
}
