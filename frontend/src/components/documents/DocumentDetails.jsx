import { useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../services/storage/db/schema";
import {
    chunkSetRepo,
    documentProcessingService,
    DEFAULT_EMBEDDING_MODEL_KEY,
} from "../../services/pipeline/pipelineClient";

export default function DocumentDetails({
    documentId,
    selectedChunkSetId,
    onSelectChunkSet,
}) {
    const documentRecord = useLiveQuery(
        () => (documentId ? db.documents.get(documentId) : undefined),
        [documentId]
    );

    const revisions = useLiveQuery(
        () =>
            documentId
                ? db.documentRevisions
                    .where("documentId")
                    .equals(documentId)
                    .reverse()
                    .sortBy("createdAt")
                : [],
        [documentId]
    );

    const activeRevisionId = documentRecord?.currentRevisionId;

    const chunkSets = useLiveQuery(
        () =>
            activeRevisionId
                ? db.chunkSets
                    .where("documentRevisionId")
                    .equals(activeRevisionId)
                    .reverse()
                    .sortBy("createdAt")
                : [],
        [activeRevisionId]
    );

    const [strategy, setStrategy] = useState("fixed-size");
    const [chunkSize, setChunkSize] = useState(400);
    const [overlap, setOverlap] = useState(50);
    const [similarityThreshold, setSimilarityThreshold] = useState(0.55);
    const [processing, setProcessing] = useState(false);
    const [progressInfo, setProgressInfo] = useState(null);
    const [errorMessage, setErrorMessage] = useState(null);

    const abortRef = useRef(null);

    if (!documentId) {
        return <p>Select a document to inspect revisions and chunk sets.</p>;
    }

    if (!documentRecord) {
        return <p>Loading document details...</p>;
    }

    const handleProcess = async () => {
        if (!activeRevisionId || processing) return;

        const controller = new AbortController();
        abortRef.current = controller;
        setProcessing(true);
        setErrorMessage(null);
        setProgressInfo(null);

        try {
            const result = await documentProcessingService.processDocument({
                projectId: documentRecord.projectId,
                documentRevisionId: activeRevisionId,
                strategy,
                chunkingConfig: {
                    chunkSize: Number(chunkSize),
                    overlap: Number(overlap),
                    minChunkSize: 30,
                    maxChunkSize: 510,
                    ...(strategy === "semantic"
                        ? { similarityThreshold: Number(similarityThreshold) }
                        : {}),
                },
                embeddingModelKey: DEFAULT_EMBEDDING_MODEL_KEY,
                signal: controller.signal,
                onProgress: (ev) => setProgressInfo(ev),
            });
            onSelectChunkSet?.(result.chunkSetId);
        } catch (err) {
            setErrorMessage(err.message);
        } finally {
            setProcessing(false);
            abortRef.current = null;
        }
    };

    const handleRetry = async (chunkSetId) => {
        if (processing) return;
        const controller = new AbortController();
        abortRef.current = controller;
        setProcessing(true);
        setErrorMessage(null);

        try {
            await documentProcessingService.retryEmbeddings({
                chunkSetId,
                embeddingModelKey: DEFAULT_EMBEDDING_MODEL_KEY,
                signal: controller.signal,
                onProgress: (ev) => setProgressInfo(ev),
            });
        } catch (err) {
            setErrorMessage(err.message);
        } finally {
            setProcessing(false);
            abortRef.current = null;
        }
    };

    return (
        <div>
            <h3>{documentRecord.name}</h3>

            <div>
                <h4>Revisions ({revisions?.length ?? 0})</h4>
                <ul>
                    {revisions?.map((rev) => (
                        <li key={rev.id}>
                            {rev.id === activeRevisionId ? "[Current] " : ""}
                            {rev.pageCount} pages · {(rev.fileSize / 1024).toFixed(1)} KB · hash{" "}
                            <code>{rev.contentHash.slice(0, 10)}</code>
                        </li>
                    ))}
                </ul>
            </div>

            <div>
                <h4>Chunk &amp; Embed</h4>
                <label>
                    Strategy:{" "}
                    <select value={strategy} onChange={(e) => setStrategy(e.target.value)}>
                        <option value="fixed-size">Fixed-size</option>
                        <option value="sentence">Sentence</option>
                        <option value="recursive">Recursive</option>
                        <option value="semantic">Semantic</option>
                    </select>
                </label>{" "}
                <label>
                    Chunk Size:{" "}
                    <input
                        type="number"
                        value={chunkSize}
                        onChange={(e) => setChunkSize(e.target.value)}
                        min={30}
                        max={510}
                    />
                </label>{" "}
                <label>
                    Overlap:{" "}
                    <input
                        type="number"
                        value={overlap}
                        onChange={(e) => setOverlap(e.target.value)}
                        min={0}
                        max={509}
                    />
                </label>{" "}
                {strategy === "semantic" && (
                    <label>
                        Similarity Threshold:{" "}
                        <input
                            type="number"
                            step="0.05"
                            min={-1}
                            max={1}
                            value={similarityThreshold}
                            onChange={(e) => setSimilarityThreshold(e.target.value)}
                        />
                    </label>
                )}{" "}
                <button type="button" onClick={handleProcess} disabled={processing}>
                    {processing ? "Processing..." : "Run Chunking & Embedding"}
                </button>
                {processing && (
                    <button type="button" onClick={() => abortRef.current?.abort()}>
                        Cancel
                    </button>
                )}
                {progressInfo && (
                    <p>
                        Stage: <strong>{progressInfo.stage}</strong> — {progressInfo.message}
                        {progressInfo.progress?.percentage != null
                            ? ` (${progressInfo.progress.percentage}%)`
                            : ""}
                    </p>
                )}
                {errorMessage && <p style={{ color: "red" }}>{errorMessage}</p>}
            </div>

            <div>
                <h4>Chunk Sets ({chunkSets?.length ?? 0})</h4>
                <ul>
                    {chunkSets?.map((set) => (
                        <li
                            key={set.id}
                            style={{
                                fontWeight: set.id === selectedChunkSetId ? "bold" : "normal",
                            }}
                        >
                            <span>
                                {set.strategy} ({set.config?.chunkSize}/{set.config?.overlap}) ·{" "}
                                {set.chunkCount} chunks · status: {set.status} · embeddings:{" "}
                                {set.embeddingStatus}
                            </span>{" "}
                            <button type="button" onClick={() => onSelectChunkSet?.(set.id)}>
                                Inspect Chunks
                            </button>{" "}
                            {(set.embeddingStatus === "failed" ||
                                set.embeddingStatus === "cancelled") && (
                                    <button
                                        type="button"
                                        onClick={() => handleRetry(set.id)}
                                        disabled={processing}
                                    >
                                        Retry Embeddings
                                    </button>
                                )}{" "}
                            <button
                                type="button"
                                onClick={async () => {
                                    await chunkSetRepo.deleteCascade(set.id);
                                    if (selectedChunkSetId === set.id) {
                                        onSelectChunkSet?.(null);
                                    }
                                }}
                            >
                                Delete
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}