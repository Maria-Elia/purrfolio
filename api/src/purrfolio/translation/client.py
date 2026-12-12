"""Who translates: nobody, or DeepL (https://developers.deepl.com/docs/api-reference/translate)."""

from typing import Protocol

import httpx

from purrfolio.config import Settings
from purrfolio.jobs import PermanentJobError

# DeepL wants a variant for English as a target.
_TARGETS = {"de": "DE", "en": "EN-GB"}


class QuotaExceeded(PermanentJobError):
    """DeepL's own monthly limit is used up (HTTP 456)."""


class Translator(Protocol):
    async def translate(self, text: str, source: str, target: str) -> str: ...


class NoTranslator:
    async def translate(self, text: str, source: str, target: str) -> str:
        raise PermanentJobError("No translation provider configured")


class DeepLTranslator:
    def __init__(
        self, api_key: str, base_url: str, *, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._transport = transport

    async def translate(self, text: str, source: str, target: str) -> str:
        async with httpx.AsyncClient(transport=self._transport, timeout=20) as client:
            response = await client.post(
                f"{self._base_url}/v2/translate",
                headers={"Authorization": f"DeepL-Auth-Key {self._api_key}"},
                json={
                    "text": [text],
                    "source_lang": source.upper(),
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
        translated: str = response.json()["translations"][0]["text"]
        return translated


def make_translator(settings: Settings) -> Translator:
    if settings.translation_provider == "deepl":
        if not settings.deepl_api_key:
            raise RuntimeError("TRANSLATION_PROVIDER=deepl needs DEEPL_API_KEY")
        return DeepLTranslator(settings.deepl_api_key, settings.deepl_url)
    return NoTranslator()
