import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useHandOver, usePinExpiry, useSetAccess, useSetRole } from "../../api/admin";
import type { Person } from "../../api/client";
import { todayIso } from "../../lib/birth";

interface SheetProps {
  person: Person;
  name: string;
  onClose: () => void;
}

export function Failed() {
  const { t } = useTranslation();
  return (
    <p className="error" role="alert">
      {t("my.failed")}
    </p>
  );
}

function Cancel({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="button-quiet" onClick={onClose}>
      {t("cancel")}
    </button>
  );
}

export function HandOver({ person, onClose, people }: SheetProps & { people: Person[] }) {
  const { t } = useTranslation();
  const handOver = useHandOver(person.id);
  const others = people.filter(
    (other) => other.active && other.role !== "adopter" && other.id !== person.id,
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const to = String(new FormData(event.currentTarget).get("to"));
    handOver.mutate(to, { onSuccess: onClose });
  }

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        {t("person.newRescuer")}
        <select name="to" required defaultValue="">
          <option value="" disabled>
            {t("person.choose")}
          </option>
          {others.map((other) => (
            <option key={other.id} value={other.id}>
              {other.name ?? other.email}
            </option>
          ))}
        </select>
      </label>
      <p className="soft">{t("person.handOverText")}</p>
      {handOver.isError && <Failed />}
      <button className="button" disabled={handOver.isPending}>
        {t("person.handOverNow")}
      </button>
    </form>
  );
}

export function ChangeRole({ person, name, onClose }: SheetProps) {
  const { t } = useTranslation();
  const setRole = useSetRole(person.id);
  const next = person.role === "admin" ? "rescuer" : "admin";
  return (
    <div className="stack">
      <p>{t(next === "admin" ? "person.adminText" : "person.rescuerText", { name })}</p>
      {setRole.isError && <Failed />}
      <button
        type="button"
        className="button"
        disabled={setRole.isPending}
        onClick={() => setRole.mutate(next, { onSuccess: onClose })}
      >
        {t(next === "admin" ? "person.toAdmin" : "person.toRescuer")}
      </button>
      <Cancel onClose={onClose} />
    </div>
  );
}

export function TakeAccess({
  person,
  name,
  onClose,
  onHandOver,
}: SheetProps & { onHandOver: () => void }) {
  const { t } = useTranslation();
  const setAccess = useSetAccess(person.id);
  return (
    <div className="stack">
      <p>{t(person.role === "adopter" ? "person.takeAdopter" : "person.takeTeam", { name })}</p>
      {person.cat_count > 0 && (
        <>
          <p>{t("person.stillCats", { name, count: person.cat_count })}</p>
          <button type="button" className="button-quiet" onClick={onHandOver}>
            {t("person.handOver", { count: person.cat_count })}
          </button>
        </>
      )}
      {setAccess.isError && <Failed />}
      <button
        type="button"
        className="button button-danger"
        disabled={setAccess.isPending}
        onClick={() => setAccess.mutate(false, { onSuccess: onClose })}
      >
        {t("person.takeAccess")}
      </button>
      <Cancel onClose={onClose} />
    </div>
  );
}

export function Expiry({ person, onClose }: SheetProps) {
  const { t } = useTranslation();
  const pin = usePinExpiry(person.id);
  const [day, setDay] = useState(person.expires_at?.slice(0, 10) ?? "");

  function submit(event: FormEvent) {
    event.preventDefault();
    pin.mutate(day, { onSuccess: onClose });
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p>{t(person.expiry_pinned ? "person.expiryPinned" : "person.expiryText")}</p>
      <label className="field">
        {t("person.deletesLabel")}
        <input
          type="date"
          required
          max={latestDay()}
          value={day}
          onChange={(event) => setDay(event.target.value)}
        />
      </label>
      {/* Always there, so that screen readers notice when the warning appears. */}
      <p className="error" role="status">
        {day !== "" && day <= todayIso() && t("person.tonight")}
      </p>
      {pin.isError && <Failed />}
      <button className="button" disabled={pin.isPending}>
        {t("save")}
      </button>
      {person.expiry_pinned && (
        <button
          type="button"
          className="button-quiet"
          disabled={pin.isPending}
          onClick={() => pin.mutate(null, { onSuccess: onClose })}
        >
          {t("person.automatic")}
        </button>
      )}
    </form>
  );
}

/** The API allows 730 days. One less, because days start at different times. */
function latestDay(): string {
  const day = new Date(todayIso());
  day.setUTCDate(day.getUTCDate() + 729);
  return day.toISOString().slice(0, 10);
}
