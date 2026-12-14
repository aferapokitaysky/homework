import asyncio
import math

from google import genai
from google.genai import types


class GeminiEventEmbedder:
    def __init__(
        self,
        api_key: str,
        model: str,
        dimensions: int,
        timeout_seconds: float,
    ) -> None:
        self._model = model
        self._dimensions = dimensions
        self._client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=int(timeout_seconds * 1000)),
        )

    async def embed(self, text: str) -> list[float]:
        response = await asyncio.to_thread(
            self._client.models.embed_content,
            model=self._model,
            contents=text,
            config=types.EmbedContentConfig(output_dimensionality=self._dimensions),
        )
        if not response.embeddings or response.embeddings[0].values is None:
            raise ValueError("Gemini returned an empty event embedding")
        values = [float(value) for value in response.embeddings[0].values]
        if len(values) != self._dimensions or any(not math.isfinite(value) for value in values):
            raise ValueError("Gemini returned an invalid event embedding")
        return values

    def close(self) -> None:
        self._client.close()
