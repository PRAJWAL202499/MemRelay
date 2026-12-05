import json
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from django.conf import settings


TIMEOUT_SECONDS = 6
MAX_RESPONSE_BYTES = 65_536


class ProviderError(Exception):
    def __init__(self, code, detail, status=502):
        super().__init__(detail)
        self.code = code
        self.status = status


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def provider_configuration():
    base_url = settings.MEMRELAY_AI_BASE_URL.rstrip("/")
    model = settings.MEMRELAY_AI_MODEL
    api_key = settings.MEMRELAY_AI_API_KEY
    try:
        parsed = urlsplit(base_url)
        valid_url = (
            parsed.hostname and not parsed.username and not parsed.password
            and not parsed.query and not parsed.fragment
            and (parsed.scheme == "https"
                 or (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1", "::1"}))
        )
        parsed.port  # Validate the configured port.
    except ValueError:
        valid_url = False
    if not valid_url or not api_key or not model or len(model) > 100:
        raise ProviderError("provider_not_configured", "Configure the AI provider or choose raw mode.", 503)
    return base_url, model, api_key


def request_completion(config, system_prompt, historical_data, max_tokens, *, timeout=TIMEOUT_SECONDS):
    base_url, model, api_key = config
    body = json.dumps({
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": historical_data},
        ],
        "max_tokens": max_tokens,
        "stream": False,
    }).encode("utf-8")
    request = Request(
        f"{base_url}/chat/completions", data=body,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=timeout) as response:
            data = response.read(MAX_RESPONSE_BYTES + 1)
    except HTTPError as error:
        status = error.code
        error.close()
        if status in (401, 403):
            raise ProviderError("provider_auth", "The AI provider rejected its credentials. Check the Django provider key and access.") from None
        if status == 404:
            raise ProviderError("provider_model", "The AI endpoint or model is unavailable. Check the Django provider URL and model.") from None
        if status == 429:
            raise ProviderError("provider_rate_limit", "The AI provider reported a rate or quota limit. Try again later.", 429) from None
        if status in (400, 413, 422):
            raise ProviderError("provider_input", "The AI provider rejected the input or settings. Check the model and configured token limits.") from None
        raise ProviderError("provider_http_error", "The AI provider rejected the request.") from None
    except TimeoutError:
        raise ProviderError("provider_timeout", "The AI provider timed out.", 504) from None
    except URLError as error:
        if isinstance(error.reason, TimeoutError):
            raise ProviderError("provider_timeout", "The AI provider timed out.", 504) from None
        raise ProviderError("provider_unavailable", "Could not reach the AI provider.", 503) from None
    except (OSError, HTTPException, UnicodeError, ValueError):
        raise ProviderError("provider_unavailable", "Could not read the AI provider response.", 503) from None

    try:
        if len(data) > MAX_RESPONSE_BYTES:
            raise ValueError
        payload = json.loads(data)
        if not isinstance(payload, dict):
            raise ValueError
    except (ValueError, RecursionError):
        raise ProviderError("invalid_provider_response", "The AI provider returned an invalid response.") from None
    return payload


def reported_usage(payload):
    usage = payload.get("usage")
    if not isinstance(usage, dict):
        return {}
    return {
        field: usage[key] for field, key in
        (("input_tokens", "prompt_tokens"), ("output_tokens", "completion_tokens"))
        if type(usage.get(key)) is int and 0 <= usage[key] <= 2_147_483_647
    }
