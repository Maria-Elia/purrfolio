import { useCallback, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Me } from "../api/client";
import { isStaff, useDeleteMe, useLogout, useMe, useUpdateMe } from "../api/queries";
import { Page } from "../components/Page";
import { Sheet } from "../components/Sheet";
import { setLanguage, type Lang } from "../i18n";
import { formatDate } from "../lib/format";
import { leave } from "../lib/leave";
import { cancelAll } from "../uploads/runner";
import { useUploads } from "../uploads/useUploads";

const NOTIFY_MODES = [
  ["all", "account.notifyAll"],
  ["unanswered", "account.notifyUnanswered"],
  ["off", "account.notifyOff"],
] as const;

export default function AccountPage() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  return (
    <Page title={t("account.title")} back={me && isStaff(me) ? "/admin" : true}>
      {me && <Account me={me} />}
    </Page>
  );
}

function Account({ me }: { me: Me }) {
  const { t } = useTranslation();
  const [name, setName] = useState(me.name ?? "");
  const saveName = useUpdateMe();
  const update = useUpdateMe();
  const logout = useLogout();
  const waiting = useUploads(me).length;
  const [asking, setAsking] = useState(false);
  const stopAsking = useCallback(() => setAsking(false), []);
  const staff = isStaff(me);

  function submitName(event: FormEvent) {
    event.preventDefault();
    saveName.mutate({ name });
  }

  function logOut() {
    logout.mutate(undefined, { onSuccess: () => leaveNothing(me) });
  }

  function changeLanguage(language: Lang) {
    setLanguage(language);
    update.mutate({ language });
  }

  return (
    <div className="stack">
      <h1>{t("account.title")}</h1>
      <p>{t("account.email", { email: me.email })}</p>

      <form className="stack" onSubmit={submitName}>
        <label className="field">
          {t("account.name")}
          <input
            autoComplete="name"
            required
            pattern=".*\S.*"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button className="button" disabled={saveName.isPending}>
          {t("save")}
        </button>
        {saveName.isSuccess && <p role="status">{t("saved")}</p>}
      </form>

      <label className="field">
        {t("language")}
        <select
          value={me.language}
          onChange={(e) => changeLanguage(e.target.value === "de" ? "de" : "en")}
        >
          <option value="de">Deutsch</option>
          <option value="en">English</option>
        </select>
      </label>

      {staff && (
        <label className="field">
          {t("account.notify")}
          <select
            value={me.notify_mode}
            onChange={(e) => update.mutate({ notify_mode: e.target.value as Me["notify_mode"] })}
          >
            {NOTIFY_MODES.map(([mode, text]) => (
              <option key={mode} value={mode}>
                {t(text)}
              </option>
            ))}
          </select>
        </label>
      )}

      {(saveName.isError || update.isError || logout.isError) && (
        <p className="error" role="alert">
          {t("account.failed")}
        </p>
      )}

      <button
        type="button"
        className="button-quiet"
        disabled={logout.isPending}
        onClick={() => (waiting > 0 ? setAsking(true) : logOut())}
      >
        {t("account.logout")}
      </button>
      <Sheet open={asking} title={t("account.logout")} onClose={stopAsking}>
        <div className="stack">
          <p>{t("account.logoutUploads", { count: waiting })}</p>
          <button type="button" className="button-quiet" onClick={stopAsking}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="button button-danger"
            disabled={logout.isPending}
            onClick={logOut}
          >
            {t("account.logout")}
          </button>
        </div>
      </Sheet>

      <h2>{t("account.data")}</h2>
      {me.expires_at && <p>{t("account.expires", { date: formatDate(me.expires_at) })}</p>}
      <a className="button-quiet" href="/api/me/export" download>
        {t("account.download")}
      </a>
      {!staff && <DeleteAccount me={me} />}
    </div>
  );
}

/** Takes this person's waiting files off the phone, then leaves. */
async function leaveNothing(me: Me) {
  await cancelAll(me.id).catch(() => {}); // no storage, no files
  leave();
}

function DeleteAccount({ me }: { me: Me }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const deleteMe = useDeleteMe();
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button type="button" className="button-quiet" onClick={() => setOpen(true)}>
        {t("account.delete")}
      </button>
      <Sheet open={open} title={t("account.deleteTitle")} onClose={close}>
        <div className="stack">
          <p>{t(me.role === "rescuer" ? "account.deleteRescuer" : "account.deleteAdopter")}</p>
          {deleteMe.isError && (
            <p className="error" role="alert">
              {t("account.failed")}
            </p>
          )}
          <button type="button" className="button-quiet" onClick={close}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="button button-danger"
            disabled={deleteMe.isPending}
            onClick={() => deleteMe.mutate(undefined, { onSuccess: () => leaveNothing(me) })}
          >
            {t("account.delete")}
          </button>
        </div>
      </Sheet>
    </>
  );
}
