import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../services/storage/db/schema";
import { DEFAULT_EMBEDDING_MODEL_KEY } from "../../services/pipeline/pipelineClient";

export default function ChunkInspector({ chunkId, onSelectChunkId }) {
    const chunk = useLiveQuery(
        () => (chunkId ? db.chunks.get(chunkId) : undefined),
        [chunkId]
    );

    const embedding = useLiveQuery(
        () =>
            chunkId
                ? db.embeddings.get(`${chunkId}::${DEFAULT_EMBEDDING_MODEL_KEY}`)
                : undefined,
        [chunkId]
    );

    const neighbors = useLiveQuery(async () => {
        if (!chunk) return { prev: null, next: null };
        const [prev, next] = await Promise.all([
            chunk.position > 0
                ? db.chunks
                    .where("[chunkSetId+position]")
                    .equals([chunk.chunkSetId, chunk.position - 1])
                    .first()
                : null,
            db.chunks
                .where("[chunkSetId+position]")
                .equals([chunk.chunkSetId, chunk.position + 1])
                .first(),
        ]);
        return { prev, next };
    }, [chunk?.id, chunk?.chunkSetId, chunk?.position]);

    if (!chunkId) {
        return <p>Select a chunk to inspect its full text and metadata.</p>;
    }

    if (!chunk) {
        return <p>Loading chunk...</p>;
    }

    return (
        <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3>Chunk #{chunk.position}</h3>
                <div>
                    <button
                        type="button"
                        disabled={!neighbors?.prev}
                        onClick={() => onSelectChunkId?.(neighbors.prev.id)}
                    >
                        Prev
                    </button>{" "}
                    <button
                        type="button"
                        disabled={!neighbors?.next}
                        onClick={() => onSelectChunkId?.(neighbors.next.id)}
                    >
                        Next
                    </button>
                </div>
            </div>

            <pre style={{ whiteSpace: "pre-wrap", padding: "12px", border: "1px solid #ccc" }}>
                {chunk.text}
            </pre>

            <h4>Metadata</h4>
            <ul>
                <li>ID: <code>{chunk.id}</code></li>
                <li>Tokens: {chunk.tokenCount} | Characters: {chunk.text.length}</li>
                <li>Pages: {chunk.metadata?.startPage}–{chunk.metadata?.endPage}</li>
                <li>Strategy: {chunk.metadata?.strategy ?? "n/a"}</li>
                <li>Split level: {chunk.metadata?.splitLevel ?? "n/a"}</li>
                <li>Sentence split: {String(Boolean(chunk.metadata?.sentenceSplit))}</li>
                {chunk.metadata?.similarityBeforeBoundary != null && (
                    <li>
                        Similarity before boundary:{" "}
                        {chunk.metadata.similarityBeforeBoundary.toFixed(4)}
                    </li>
                )}
                {chunk.metadata?.warning && (
                    <li style={{ color: "#b45309" }}>
                        Warning: {chunk.metadata.warning.message || String(chunk.metadata.warning)}
                    </li>
                )}
                <li>
                    Embedding:{" "}
                    {embedding
                        ? `Persisted (${embedding.dimensions}d, ${embedding.modelKey})`
                        : "Not generated yet"}
                </li>
            </ul>
        </div>
    );
}