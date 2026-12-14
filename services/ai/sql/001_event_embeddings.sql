CREATE TABLE IF NOT EXISTS ai_index.event_index_state (
    event_id uuid PRIMARY KEY,
    source_occurred_at timestamptz NOT NULL,
    message_id uuid NOT NULL,
    status text NOT NULL CHECK (status IN ('public', 'private', 'cancelled'))
);

CREATE TABLE IF NOT EXISTS ai_index.event_embeddings (
    event_id uuid PRIMARY KEY REFERENCES ai_index.event_index_state(event_id) ON DELETE CASCADE,
    content_hash char(64) NOT NULL,
    model text NOT NULL,
    embedding vector(768) NOT NULL,
    indexed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_embeddings_vector_hnsw
    ON ai_index.event_embeddings USING hnsw (embedding vector_cosine_ops);
