"""Adaptor Google Gen AI SDK dengan eksekusi fungsi manual.

Aturan Draf Teknis 0.1 hlm. 4, 10, dan 11:
- Dijalankan dari proses `worker`, atau dari `api` bila `AGENT_ON_DEMAND=true`
  (memakai `GEMINI_API_KEY` dan `GEMINI_MODEL`).
- Automatic function calling dimatikan; server yang menjalankan setiap alat.
- Riwayat percakapan (termasuk `thought_signature`) hanya ada di memori dan tidak disimpan.
- Klien yang disuntikkan (tes) selalu berlabel `MOCK`, bukan eksekusi model langsung.

Uji nyata 25 Des 2026: `gemini-3.5-flash-lite` selesai dalam anggaran 60 detik;
`gemini-3.6-flash` dan `gemini-3.8-flash` berakhir HTTP 504 karena terlalu lambat.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Sequence
from typing import Any

from google import genai
from google.genai import errors, types

from app.agent.ports import ModelToolCall
from app.agent.prompts import SYSTEM_INSTRUCTION_DRAFT
from app.agent.tools import ALLOWED_TOOLS, tool_declarations
from app.config import get_settings

logger = logging.getLogger(__name__)

# Asumsi: API menolak tenggat yang terlalu pendek; executor tetap menegakkan 60 detik.
MIN_REQUEST_TIMEOUT_SECONDS = 10.0
# Gemini kadang menjawab "sibuk" sesaat. Dicoba lagi dua kali, hanya selama sisa waktu tugas
# masih cukup untuk satu permintaan. Kuota (429) dan tenggat (504) tidak diulang.
TRANSIENT_HTTP_CODES = frozenset({500, 502, 503})
RETRY_DELAYS_SECONDS = (1.0, 3.0)
# Tiap giliran hanya memilih satu alat dari daftar yang diizinkan; aturan ditegakkan server.
THINKING_LEVEL = types.ThinkingLevel.LOW
# Kecuali saat menyusun jawaban percakapan: membandingkan toko dan memilih hitungan yang
# dibutuhkan. Belum diuji dengan Gemini sungguhan; lebih lambat daripada LOW.
ANSWER_THINKING_LEVEL = types.ThinkingLevel.MEDIUM


class GeminiConversation:
    def __init__(
        self,
        client: Any,
        model_name: str,
        user_text: str,
        system_instruction: str = SYSTEM_INSTRUCTION_DRAFT,
        tools: Sequence[Any] = ALLOWED_TOOLS,
    ) -> None:
        self._client = client
        self._model = model_name
        self._system_instruction = system_instruction
        self._tools = tuple(tools)
        self._contents: list[types.Content] = [
            types.Content(role="user", parts=[types.Part.from_text(text=user_text)])
        ]

    def _config(
        self, allowed_tools: Sequence[str], timeout_seconds: float
    ) -> types.GenerateContentConfig:
        declarations = [
            types.FunctionDeclaration(
                name=d["name"],
                description=d["description"],
                # Alat tanpa argumen dikirim tanpa skema parameter, bukan objek kosong.
                parameters_json_schema=d["parameters"] if d["parameters"]["properties"] else None,
            )
            for d in tool_declarations(self._tools)
        ]
        timeout_ms = int(max(timeout_seconds, MIN_REQUEST_TIMEOUT_SECONDS) * 1000)
        return types.GenerateContentConfig(
            system_instruction=self._system_instruction,
            tools=[types.Tool(function_declarations=declarations)],
            tool_config=types.ToolConfig(
                function_calling_config=types.FunctionCallingConfig(
                    mode=types.FunctionCallingConfigMode.ANY,
                    allowed_function_names=list(allowed_tools),
                )
            ),
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
            thinking_config=types.ThinkingConfig(
                thinking_level=(
                    ANSWER_THINKING_LEVEL if "answer_user" in allowed_tools else THINKING_LEVEL
                )
            ),
            http_options=types.HttpOptions(timeout=timeout_ms),
        )

    def next_calls(
        self, allowed_tools: Sequence[str], timeout_seconds: float
    ) -> list[ModelToolCall]:
        response = self._generate(allowed_tools, timeout_seconds)
        calls = response.function_calls or []
        if calls:
            # Konten model dikembalikan utuh agar thought_signature tidak hilang.
            self._contents.append(response.candidates[0].content)
        return [
            ModelToolCall(name=call.name or "", args=dict(call.args or {}), call_id=call.id)
            for call in calls
        ]

    def _generate(self, allowed_tools: Sequence[str], timeout_seconds: float) -> Any:
        """Satu giliran model. Riwayat baru ditambah setelah berhasil, jadi aman diulang."""
        deadline = time.monotonic() + timeout_seconds
        delays = list(RETRY_DELAYS_SECONDS)
        while True:
            try:
                return self._client.models.generate_content(
                    model=self._model,
                    contents=list(self._contents),
                    config=self._config(allowed_tools, deadline - time.monotonic()),
                )
            except errors.APIError as exc:
                if exc.code not in TRANSIENT_HTTP_CODES or not delays:
                    raise
                delay = delays.pop(0)
                if deadline - time.monotonic() - delay < MIN_REQUEST_TIMEOUT_SECONDS:
                    raise
                logger.warning("Gemini sibuk (%s); mencoba lagi.", exc.code)
                time.sleep(delay)

    def add_results(self, results: Sequence[tuple[ModelToolCall, dict[str, Any]]]) -> None:
        parts = [
            types.Part(
                function_response=types.FunctionResponse(
                    id=call.call_id, name=call.name, response=result
                )
            )
            for call, result in results
        ]
        self._contents.append(types.Content(role="user", parts=parts))


class GeminiManualAdapter:
    def __init__(self, client: Any | None = None, model_name: str | None = None) -> None:
        settings = get_settings()
        self.model_name = model_name or settings.gemini_model
        if client is not None:
            self.mode = "MOCK"
        else:
            if not settings.gemini_api_key:
                raise RuntimeError(
                    "GEMINI_API_KEY belum tersedia di lingkungan worker. "
                    "Tidak ada panggilan model yang dilakukan."
                )
            client = genai.Client(api_key=settings.gemini_api_key, vertexai=False)
            self.mode = "LIVE"
        self._client = client

    def new_conversation(
        self,
        user_text: str,
        *,
        system_instruction: str | None = None,
        tools: Sequence[Any] | None = None,
    ) -> GeminiConversation:
        return GeminiConversation(
            self._client,
            self.model_name,
            user_text,
            system_instruction or SYSTEM_INSTRUCTION_DRAFT,
            tools or ALLOWED_TOOLS,
        )
