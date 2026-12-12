import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useInvite, type Invitation } from "../../api/admin";
import { statusOf } from "../../api/client";
import { useMe } from "../../api/queries";
import { Page } from "../../components/Page";
import { currentLanguage } from "../../i18n";
import type { Invited } from "./TeamPage";

function problemOf(error: unknown) {
  const status = statusOf(error);
  if (status === 409) return "invite.known";
  if (status === 422) return "invite.invalid";
  return "my.failed";
}

export function InvitePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const invite = useInvite();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (field: string) => String(form.get(field)).trim();
    const body: Invitation = {
      email: text("email"),
      name: text("name"),
      role: text("role") === "admin" ? "admin" : "rescuer",
      language: text("language") === "en" ? "en" : "de",
    };
    invite.mutate(body, {
      onSuccess: ({ mail_sent }) => {
        const invited: Invited = { name: body.name, mailSent: mail_sent };
        void navigate("/admin/team", { replace: true, state: { invited } });
      },
    });
  }

  return (
    <Page title={t("invite.title")} back>
      <form className="stack" onSubmit={submit}>
        <h1>{t("invite.title")}</h1>
        <p>{t("invite.text")}</p>
        <label className="field">
          <span>{t("invite.name")} *</span>
          <input name="name" autoComplete="off" required pattern=".*\S.*" maxLength={100} />
        </label>
        <label className="field">
          <span>{t("invite.email")} *</span>
          <input name="email" type="email" autoComplete="off" required maxLength={320} />
        </label>
        {me?.role === "operator" && (
          <fieldset>
            <legend>{t("invite.role")}</legend>
            {(["rescuer", "admin"] as const).map((role) => (
              <label key={role} className="choice">
                <input type="radio" name="role" value={role} defaultChecked={role === "rescuer"} />
                {t(`invite.as.${role}`)}
              </label>
            ))}
          </fieldset>
        )}
        <label className="field">
          {t("invite.language")}
          <select name="language" defaultValue={currentLanguage()}>
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </select>
        </label>
        {invite.isError && (
          <p className="error" role="alert">
            {t(problemOf(invite.error))}
          </p>
        )}
        <button className="button" disabled={invite.isPending}>
          {t("invite.send")}
        </button>
        <p className="soft">{t("invite.needed")}</p>
      </form>
    </Page>
  );
}
