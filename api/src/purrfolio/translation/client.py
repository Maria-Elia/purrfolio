"""Who translates: nobody, DeepL (https://developers.deepl.com/docs/api-reference/translate)
or Microsoft Translator (https://learn.microsoft.com/azure/ai-services/translator/text-translation/reference/v3/translate)."""

from typing import NamedTuple, Protocol

import httpx

from purrfolio.config import Settings
from purrfolio.jobs import PermanentJobError

# DeepL wants a variant for English as a target.
_TARGETS = {"de": "DE", "en": "EN-GB"}


class QuotaExceeded(PermanentJobError):
    """The provider's own monthly limit is used up (DeepL: HTTP 456, Microsoft: 403001)."""


class Translation(NamedTuple):
    text: str
    # The language the original is really written in, as the translator saw it ("de", "en",
    # or another one), whatever the person who wrote it chose.
    source: str


class Translator(Protocol):
    async def translate(self, text: str, target: str) -> Translation: ...


class NoTranslator:
    async def translate(self, text: str, target: str) -> Translation:
        raise PermanentJobError("No translation provider configured")


class DeepLTranslator:
    def __init__(
        self, api_key: str, base_url: str, *, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._transport = transport

    async def translate(self, text: str, target: str) -> Translation:
        # No source_lang: DeepL detects the language itself, so a text written in English
        # while the page was set to German is still recognised as English.
        async with httpx.AsyncClient(transport=self._transport, timeout=20) as client:
            response = await client.post(
                f"{self._base_url}/v2/translate",
                headers={"Authorization": f"DeepL-Auth-Key {self._api_key}"},
                json={
                    "text": [text],
                    "target_lang": _TARGETS[target],
                    "preserve_formatting": True,
                },
            )
        if response.status_code == 456:
            raise QuotaExceeded("DeepL's quota is used up")
        if response.status_code in (400, 403, 404, 413):
            # A wrong key or a request that can never work: retrying won't help.
            raise PermanentJobError(f"DeepL refused the request ({response.status_code})")
        response.raise_for_status()  # 429 and 5xx: the queue tries again later
        [result] = response.json()["translations"]
        return Translation(str(result["text"]), str(result["detected_source_language"]).lower())


class MicrosoftTranslator:
    def __init__(
        self,
        api_key: str,
        region: str,
        url: str,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._region = region
        self._url = url
        self._transport = transport

    async def translate(self, text: str, target: str) -> Translation:
        # No "from": Microsoft detects the language itself, as DeepL does.
        headers = {"Ocp-Apim-Subscription-Key": self._api_key}
        if self._region:
            headers["Ocp-Apim-Subscription-Region"] = self._region
        async with httpx.AsyncClient(transport=self._transport, timeout=20) as client:
            response = await client.post(
                self._url,
                params={"api-version": "3.0", "to": target, "textType": "plain"},
                headers=headers,
                json=[{"Text": text}],
            )
        if response.status_code == 403 and _error_code(response) == 403001:
            raise QuotaExceeded("Microsoft's free quota is used up")
        if response.status_code in (400, 401, 403, 404, 413):
            # A wrong key, a blocked network or a request that can never work.
            raise PermanentJobError(f"Microsoft refused the request ({response.status_code})")
        response.raise_for_status()  # 429 and 5xx: the queue tries again later
        [result] = response.json()
        [translation] = result["translations"]
        return Translation(
            str(translation["text"]), str(result["detectedLanguage"]["language"]).lower()
        )


def _error_code(response: httpx.Response) -> int | None:
    try:
        return int(response.json()["error"]["code"])
    except (ValueError, KeyError, TypeError):
        return None


def make_translator(settings: Settings) -> Translator:
    if settings.translation_provider == "deepl":
        if not settings.deepl_api_key:
            raise RuntimeError("TRANSLATION_PROVIDER=deepl needs DEEPL_API_KEY")
        return DeepLTranslator(settings.deepl_api_key, settings.deepl_url)
    if settings.translation_provider == "microsoft":
        if not settings.microsoft_translator_key:
            raise RuntimeError("TRANSLATION_PROVIDER=microsoft needs MICROSOFT_TRANSLATOR_KEY")
        return MicrosoftTranslator(
            settings.microsoft_translator_key,
            settings.microsoft_translator_region,
            settings.microsoft_translator_url,
        )
    return NoTranslator()
