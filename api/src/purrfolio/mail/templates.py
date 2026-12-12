"""Plain-text DE/EN email texts.

Emails never contain message text or names written by other users: copied into an
email from our own domain, "pay at evil.example" would look like it came from us.
User-written values that do appear (cat names) go through one_line() first."""

from datetime import date

Template = dict[str, tuple[str, str]]

LOGIN_CODE: Template = {
    "de": (
        "Dein Anmeldecode: {code}",
        "Dein Code für Purrfolio lautet {code}.\n\n"
        "Er ist {minutes} Minuten gültig. Wenn du ihn nicht angefordert hast, "
        "kannst du diese E-Mail ignorieren.",
    ),
    "en": (
        "Your login code: {code}",
        "Your Purrfolio code is {code}.\n\n"
        "It is valid for {minutes} minutes. If you didn't request it, "
        "you can ignore this email.",
    ),
}

INVITE: Template = {
    "de": (
        "Du wurdest zu Purrfolio eingeladen",
        "Hallo {name},\n\n"
        "du wurdest eingeladen, Katzenprofile in Purrfolio zu pflegen.\n\n"
        "Öffne {app_url} und melde dich mit dieser E-Mail-Adresse an. "
        "Du bekommst dann einen Code per E-Mail, ein Passwort brauchst du nicht.",
    ),
    "en": (
        "You've been invited to Purrfolio",
        "Hi {name},\n\n"
        "you've been invited to maintain cat profiles in Purrfolio.\n\n"
        "Open {app_url} and log in with this email address. "
        "You'll get a code by email, no password needed.",
    ),
}

NEW_MESSAGE: Template = {
    "de": (
        "Neue Nachricht zu {cat}",
        "Hallo,\n\nes gibt Neues im Gespräch über {cat}.\n\nZum Gespräch: {link}\n",
    ),
    "en": (
        "New message about {cat}",
        "Hi,\n\nthere's something new in the conversation about {cat}.\n\n"
        "Open the conversation: {link}\n",
    ),
}

NEW_THREAD: Template = {
    "de": (
        "Neue Frage zu {cat}",
        "Hallo,\n\njemand hat eine neue Frage zu {cat} gestellt.\n\n"
        "Zum Gespräch: {link}\n\n"
        "Diese E-Mails kannst du in deinem Konto abbestellen: {account_link}\n",
    ),
    "en": (
        "New question about {cat}",
        "Hi,\n\nsomeone asked a new question about {cat}.\n\n"
        "Open the conversation: {link}\n\n"
        "You can turn these emails off in your account: {account_link}\n",
    ),
}

UNANSWERED: Template = {
    "de": (
        "Unbeantwortete Fragen in Purrfolio",
        "Hallo,\n\ndiese Fragen warten seit über {hours} Stunden auf eine Antwort:\n\n"
        "{items}\n\n"
        "Diese E-Mails kannst du in deinem Konto abbestellen: {account_link}\n",
    ),
    "en": (
        "Unanswered questions in Purrfolio",
        "Hi,\n\nthese questions have been waiting for an answer "
        "for more than {hours} hours:\n\n"
        "{items}\n\n"
        "You can turn these emails off in your account: {account_link}\n",
    ),
}

DELETION_REMINDER: Template = {
    "de": (
        "Dein Purrfolio-Konto wird bald gelöscht",
        "Hallo,\n\ndu warst länger nicht in Purrfolio. Ab dem {date} werden dein Konto "
        "und deine Fragen automatisch gelöscht.\n\n"
        "Suchst du noch? Melde dich einfach an, dann bleibt alles erhalten: {link}\n\n"
        "Wenn nicht, musst du nichts tun.\n",
    ),
    "en": (
        "Your Purrfolio account will be deleted soon",
        "Hi,\n\nyou haven't been on Purrfolio for a while. From {date}, your account "
        "and your questions will be deleted automatically.\n\n"
        "Still looking? Just log in and everything stays: {link}\n\n"
        "If not, there's nothing you need to do.\n",
    ),
}

TRANSLATION_CAP: Template = {
    "de": (
        "Purrfolio: Übersetzungen pausieren bis Monatsende",
        "Hallo,\n\ndie Übersetzungen für {month} haben die Grenze erreicht, die du in den "
        "Einstellungen gesetzt hast. Neue und geänderte Texte werden erst im nächsten "
        "Monat übersetzt. Bis dahin sehen alle die Originale.\n\n"
        "Die Grenze ändern: {link}\n",
    ),
    "en": (
        "Purrfolio: translations pause until the end of the month",
        "Hi,\n\ntranslations for {month} have reached the limit you set in the settings. "
        "New and changed texts will be translated next month. Until then everyone sees "
        "the originals.\n\n"
        "Change the limit: {link}\n",
    ),
}

MONTHS_EN = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)


def one_line(value: str, limit: int = 60) -> str:
    """A user-written value made safe for a subject line: printable characters only,
    whitespace collapsed, at most `limit` characters."""
    printable = "".join(ch if ch.isprintable() else " " for ch in value)
    text = " ".join(printable.split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def format_date(day: date, language: str) -> str:
    if language == "en":
        return f"{day.day} {MONTHS_EN[day.month - 1]} {day.year}"
    return f"{day.day:02d}.{day.month:02d}.{day.year}"


MONTHS_DE = (
    "Januar",
    "Februar",
    "März",
    "April",
    "Mai",
    "Juni",
    "Juli",
    "August",
    "September",
    "Oktober",
    "November",
    "Dezember",
)


def format_month(year: int, month: int, language: str) -> str:
    names = MONTHS_EN if language == "en" else MONTHS_DE
    return f"{names[month - 1]} {year}"


def render(template: Template, language: str, **values: object) -> tuple[str, str]:
    subject, body = template.get(language, template["de"])
    return subject.format(**values), body.format(**values)
