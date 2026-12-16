import asyncio
from uuid import UUID

from app.event_search import SemanticEventSearch
from app.indexing_store import SemanticEventMatch


class FakeEmbedder:
    def __init__(self) -> None:
        self.inputs: list[str] = []

    async def embed(self, text: str) -> list[float]:
        self.inputs.append(text)
        return [0.1, 0.2]


class FakeStore:
    def __init__(self) -> None:
        self.arguments: tuple[list[float], list[UUID], str, int] | None = None

    async def search_public_candidates(
        self,
        embedding: list[float],
        candidate_ids: list[UUID],
        model: str,
        limit: int,
    ) -> list[SemanticEventMatch]:
        self.arguments = (embedding, candidate_ids, model, limit)
        return [SemanticEventMatch(candidate_ids[0], 0.9)]


def test_search_normalizes_query_and_restricts_store_to_core_candidates() -> None:
    first_id = UUID("38123456-7890-1234-5678-901234567890")
    second_id = UUID("48123456-7890-1234-5678-901234567890")
    embedder = FakeEmbedder()
    store = FakeStore()
    searcher = SemanticEventSearch(store, embedder, "gemini-embedding-2")

    results = asyncio.run(searcher.search("  настільні\n  ігри  ", [first_id, second_id]))

    assert embedder.inputs == ["настільні ігри"]
    assert store.arguments == ([0.1, 0.2], [first_id, second_id], "gemini-embedding-2", 200)
    assert results == [SemanticEventMatch(first_id, 0.9)]
