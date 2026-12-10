"""Plain DE/EN email texts. Replaced by Babel-based templates in plan 4."""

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


def render(template: Template, language: str, **values: object) -> tuple[str, str]:
    subject, body = template.get(language, template["de"])
    return subject.format(**values), body.format(**values)
