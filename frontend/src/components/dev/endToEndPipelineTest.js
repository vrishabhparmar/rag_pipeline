import { db } from "../../services/storage/db/schema";
import { IngestionService } from "../../services/ingestion/IngestionService";
import { ChunkSetRepository } from "../../services/storage/db/repositories/ChunkSetRepository";
import { ChunkRepository } from "../../services/storage/db/repositories/ChunkRepository";
import { EmbeddingRepository } from "../../services/storage/db/repositories/EmbeddingRepository";
import { ChunkingService } from "../../services/chunking/ChunkingService";
import { TransformersTokenCounter } from "../../services/chunking/tokenizers/TransformersTokenCounter";
import { TransformersEmbeddingProvider } from "../../services/providers/implementations/embeddings/TransformersEmbeddingProvider";
import { EmbeddingService } from "../../services/embeddings/EmbeddingService";
import { DocumentProcessingService } from "../../services/pipeline/DocumentProcessingService";
import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../../services/providers/implementations/embeddings/embeddingModelCatelog";

function assert(condition, message) {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
}

function createPipeline() {
    const model = EMBEDDING_MODELS.find((m) => m.id === DEFAULT_EMBEDDING_MODEL);
    const modelKey = "transformers/all-MiniLM-L6-v2";

    const chunkSetRepo = new ChunkSetRepository();
    const chunkRepo = new ChunkRepository();
    const embeddingRepo = new EmbeddingRepository();
    const chunkingService = new ChunkingService();
    const tokenCounter = new TransformersTokenCounter({ modelId: model.modelId });
    const embeddingProvider = new TransformersEmbeddingProvider();
    const embeddingService = new EmbeddingService({
        embeddingProvider,
        modelId: model.modelId,
        modelKey,
        dimensions: 384,
        batchSize: 16,
        device: "wasm",
    });

    const orchestrator = new DocumentProcessingService({
        chunkSetRepository: chunkSetRepo,
        chunkRepository: chunkRepo,
        embeddingRepository: embeddingRepo,
        chunkingService,
        embeddingService,
        tokenCounter,
    });

    return {
        model,
        modelKey,
        chunkSetRepo,
        chunkRepo,
        embeddingRepo,
        tokenCounter,
        embeddingProvider,
        orchestrator,
    };
}

// ---------------------------------------------------------------------------
// 1. Failure & Recovery Scenarios (missing content, chunking fail, retry)
// ---------------------------------------------------------------------------
export async function testFailureAndRecovery() {
    const {
        modelKey,
        chunkSetRepo,
        chunkRepo,
        embeddingRepo,
        tokenCounter,
        embeddingProvider,
        orchestrator,
    } = createPipeline();

    const projectId = `proj-rec-${Date.now()}`;
    const revisionId = `rev-rec-${Date.now()}`;
    const createdSetIds = [];

    try {
        // 1a. Missing document content -> fails before creating chunkSet
        let missingThrew = false;
        try {
            await orchestrator.processDocument({
                projectId,
                documentRevisionId: "non-existent-revision",
                strategy: "fixed-size",
            });
        } catch {
            missingThrew = true;
        }
        assert(missingThrew, "Expected missing document content to throw");

        // Seed content for remaining failure tests
        await db.documentContents.add({
            revisionId,
            fullText: "Recovery test sentence. ".repeat(40),
            pages: [
                {
                    pageNumber: 1,
                    text: Array.from(
                        { length: 120 },
                        (_, i) => `Recovery sentence ${i + 1} validates partial batch retry.`
                    ).join(" "),
                },
            ],
        });

        // 1b. Chunking failure (invalid strategy) -> chunkSet marked failed at stage="chunking"
        let chunkingFailed = false;
        try {
            await orchestrator.processDocument({
                projectId,
                documentRevisionId: revisionId,
                strategy: "invalid-strategy",
            });
        } catch {
            chunkingFailed = true;
        }
        assert(chunkingFailed, "Expected invalid strategy to fail");
        const setsAfterChunkFail = await chunkSetRepo.getByRevision(revisionId);
        assert(
            setsAfterChunkFail.length === 1 &&
            setsAfterChunkFail[0].status === "failed" &&
            setsAfterChunkFail[0].error?.stage === "chunking",
            "Expected failed chunkSet at stage='chunking'"
        );
        createdSetIds.push(setsAfterChunkFail[0].id);

        // 1c. Simulate embedding failure mid-way, then recover with retryEmbeddings()
        const controller = new AbortController();
        let aborted = false;
        try {
            await orchestrator.processDocument({
                projectId,
                documentRevisionId: revisionId,
                strategy: "fixed-size",
                chunkingConfig: { chunkSize: 60, overlap: 10, minChunkSize: 10, maxChunkSize: 510 },
                signal: controller.signal,
                onProgress: (ev) => {
                    if (ev.stage === "embedding" && ev.progress?.processed > 0) {
                        controller.abort();
                    }
                },
            });
        } catch (err) {
            aborted = err?.name === "AbortError";
        }
        assert(aborted, "Expected AbortError during embedding");

        const allSets = await chunkSetRepo.getByRevision(revisionId);
        const partialSet = allSets.find((s) => s.status === "cancelled");
        assert(Boolean(partialSet), "Expected cancelled chunkSet");
        createdSetIds.push(partialSet.id);

        const retryRes = await orchestrator.retryEmbeddings({
            chunkSetId: partialSet.id,
            embeddingModelKey: modelKey,
        });
        const completedSet = await chunkSetRepo.getById(partialSet.id);
        assert(
            completedSet.status === "completed" && completedSet.embeddingStatus === "completed",
            "Expected retryEmbeddings to complete chunkSet"
        );
        console.log("Failure & Recovery scenarios PASS:", retryRes);
    } finally {
        for (const setId of createdSetIds) {
            const chunks = await chunkRepo.getByChunkSet(setId).catch(() => []);
            const keys = chunks.map((c) => `${c.id}::${modelKey}`);
            if (keys.length > 0) await db.embeddings.bulkDelete(keys).catch(() => { });
            await chunkRepo.deleteByChunkSet(setId).catch(() => { });
            await db.chunkSets.delete(setId).catch(() => { });
        }
        await db.documentContents.delete(revisionId).catch(() => { });
        await tokenCounter.dispose();
        await embeddingProvider.dispose();
    }
}

// ---------------------------------------------------------------------------
// 2. End-to-End Real PDF Upload -> Ingestion -> Processing (Persists across reload)
// ---------------------------------------------------------------------------
export function testEndToEndPDFPipeline() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";

    input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;

        const {
            modelKey,
            chunkSetRepo,
            chunkRepo,
            embeddingRepo,
            tokenCounter,
            embeddingProvider,
            orchestrator,
        } = createPipeline();

        const ingestionService = new IngestionService();
        const projectId = "e2e-pdf-project";

        try {
            // 1. Ingest PDF
            const ingestRes = await ingestionService.ingest({ file, projectId });
            console.log("1. PDF Ingested:", ingestRes);

            // 2. Process with fixed-size
            const resA = await orchestrator.processDocument({
                projectId,
                documentRevisionId: ingestRes.revisionId,
                strategy: "fixed-size",
                embeddingModelKey: modelKey,
                onProgress: (ev) => console.log("[E2E fixed-size]", ev),
            });

            // 3. Process same revision with sentence strategy
            const resB = await orchestrator.processDocument({
                projectId,
                documentRevisionId: ingestRes.revisionId,
                strategy: "sentence",
                embeddingModelKey: modelKey,
                onProgress: (ev) => console.log("[E2E sentence]", ev),
            });

            const resC = await orchestrator.processDocument({
                projectId,
                documentRevisionId: ingestRes.revisionId,
                strategy: "recursive",
                embeddingModelKey: modelKey,
                onProgress: (ev) => console.log("[E2E recursive]", ev),
            });

            const resD = await orchestrator.processDocument({
                projectId,
                documentRevisionId: ingestRes.revisionId,
                strategy: "semantic",
                embeddingModelKey: modelKey,
                onProgress: (ev) => console.log("[E2E semantic]", ev),
            });

            // 4. Verify all records exist in IndexedDB
            const sets = await chunkSetRepo.getByRevision(ingestRes.revisionId);
            const chunksA = await chunkRepo.getByChunkSet(resA.chunkSetId);
            const chunksB = await chunkRepo.getByChunkSet(resB.chunkSetId);
            const chunksC = await chunkRepo.getByChunkSet(resC.chunkSetId);
            const chunksD = await chunkRepo.getByChunkSet(resD.chunkSetId);

            const embsA = await embeddingRepo.getByChunkIdsAndModel(
                chunksA.map((c) => c.id),
                modelKey
            );

            const embsB = await embeddingRepo.getByChunkIdsAndModel(
                chunksB.map((c) => c.id),
                modelKey
            );

            const embsC = await embeddingRepo.getByChunkIdsAndModel(
                chunksC.map((c) => c.id),
                modelKey
            );

            const embsD = await embeddingRepo.getByChunkIdsAndModel(
                chunksD.map((c) => c.id),
                modelKey
            );

            assert(sets.length >= 2, "Expected >= 2 chunkSets on revision");
            assert(chunksA.length === resA.chunkCount && embsA.length === chunksA.length, "E2E persistence mismatch fixed-size");
            assert(chunksB.length === resB.chunkCount && embsB.length === chunksB.length, "E2E persistence mismatch sentence");
            assert(chunksC.length === resC.chunkCount && embsC.length === chunksC.length, "E2E persistence mismatch recursive");
            assert(chunksD.length === resD.chunkCount && embsD.length === chunksD.length, "E2E persistence mismatch semantic");


            console.log("E2E PDF Pipeline PASS! Reload browser and run verifyPersistedRevision('" + ingestRes.revisionId + "') to confirm durability.", {
                revisionId: ingestRes.revisionId,
                chunkSetIds: [resA.chunkSetId, resB.chunkSetId, resC.chunkSetId, resD.chunkSetId],
            });
            assert(
                chunksA.length === resA.chunkCount &&
                chunksB.length === resB.chunkCount &&
                chunksC.length === resC.chunkCount &&
                chunksD.length === resD.chunkCount,
                "E2E persistence mismatch: chunk counts differ across strategies"
            );

            assert(
                embsA.length === chunksA.length &&
                embsB.length === chunksB.length &&
                embsC.length === chunksC.length &&
                embsD.length === chunksD.length,
                "E2E persistence mismatch: embedding counts differ across strategies"
            );

        } catch (error) {
            console.error("E2E PDF Pipeline failed:", error);
        } finally {
            await tokenCounter.dispose();
            await embeddingProvider.dispose();
        }
    };

    input.click();
}

export async function verifyPersistedRevision(revisionId) {
    const sets = await db.chunkSets.where("documentRevisionId").equals(revisionId).toArray();
    const chunks = await db.chunks.where("documentRevisionId").equals(revisionId).toArray();
    console.log("Persisted after reload:", { revisionId, chunkSets: sets.length, chunks: chunks.length, sets });
    return { sets, chunks };
}

// ---------------------------------------------------------------------------
// 3. Performance Benchmark (1-page, 20-page, 50-page) — Section 1