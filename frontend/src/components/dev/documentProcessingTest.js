import { db } from "../../services/storage/db/schema";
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

export async function testDocumentProcessing() {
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

    const projectId = `proj-orch-${Date.now()}`;
    const revisionId = `rev-orch-${Date.now()}`;
    const createdSetIds = [];

    try {
        // Seed a temporary documentContents record
        await db.documentContents.add({
            revisionId,
            fullText: "Page one text. ".repeat(30),
            pages: [
                {
                    pageNumber: 1,
                    text: Array.from(
                        { length: 20 },
                        (_, i) => `Sentence ${i + 1} tests full document processing orchestration.`
                    ).join(" "),
                },
                {
                    pageNumber: 2,
                    text: Array.from(
                        { length: 15 },
                        (_, i) => `Page two sentence ${i + 1} verifies multi-page persistence.`
                    ).join(" "),
                },
            ],
        });

        // 1. End-to-end processing with fixed-size strategy
        const stagesSeen = [];
        const res1 = await orchestrator.processDocument({
            projectId,
            documentRevisionId: revisionId,
            strategy: "fixed-size",
            chunkingConfig: { chunkSize: 80, overlap: 10, minChunkSize: 10, maxChunkSize: 510 },
            embeddingModelKey: modelKey,
            onProgress: (event) => stagesSeen.push(event.stage),
        });
        createdSetIds.push(res1.chunkSetId);

        const set1 = await chunkSetRepo.getById(res1.chunkSetId);
        const chunks1 = await chunkRepo.getByChunkSet(res1.chunkSetId);
        const embeddings1 = await embeddingRepo.getByChunkIdsAndModel(
            chunks1.map((c) => c.id),
            modelKey
        );

        assert(set1.status === "completed" && set1.embeddingStatus === "completed", "Expected completed status");
        assert(chunks1.length === res1.chunkCount && chunks1.length > 0, "Chunks mismatch");
        assert(embeddings1.length === chunks1.length, "Embeddings count must match chunks count");
        assert(stagesSeen.includes("chunking") && stagesSeen.includes("embedding") && stagesSeen.includes("completed"), "Missing expected progress stages");
        console.log("1. End-to-end processDocument (fixed-size) PASS:", res1);

        // 2. Process the same revision with another strategy (sentence)
        const res2 = await orchestrator.processDocument({
            projectId,
            documentRevisionId: revisionId,
            strategy: "sentence",
            chunkingConfig: { chunkSize: 100, overlap: 15, minChunkSize: 10, maxChunkSize: 510 },
            embeddingModelKey: modelKey,
        });
        createdSetIds.push(res2.chunkSetId);

        const revisionSets = await chunkSetRepo.getByRevision(revisionId);
        assert(revisionSets.length === 2, `Expected 2 chunk sets on revision, got ${revisionSets.length}`);
        console.log("2. Multiple strategies on same revision PASS");

        // 3. Cancellation via AbortSignal
        const controller = new AbortController();
        let cancelledThrew = false;
        try {
            await orchestrator.processDocument({
                projectId,
                documentRevisionId: revisionId,
                strategy: "fixed-size",
                chunkingConfig: { chunkSize: 80, overlap: 10, minChunkSize: 10, maxChunkSize: 510 },
                signal: controller.signal,
                onProgress: (event) => {
                    if (event.stage === "chunk_persistence") {
                        controller.abort();
                    }
                },
            });
        } catch (err) {
            cancelledThrew = err?.name === "AbortError";
        }
        assert(cancelledThrew, "Expected AbortError on cancellation");

        const allSetsAfterCancel = await chunkSetRepo.getByRevision(revisionId);
        const cancelledSet = allSetsAfterCancel.find((s) => s.status === "cancelled");
        assert(Boolean(cancelledSet), "Expected cancelled chunkSet record");
        createdSetIds.push(cancelledSet.id);
        console.log("3. Cancellation handling PASS");

        // 4. Retry recovery on cancelled/failed chunkSet
        const retryRes = await orchestrator.retryEmbeddings({
            chunkSetId: cancelledSet.id,
            embeddingModelKey: modelKey,
        });
        const recoveredSet = await chunkSetRepo.getById(cancelledSet.id);
        assert(recoveredSet.status === "completed" && recoveredSet.embeddingStatus === "completed", "Expected retryEmbeddings to complete chunkSet");
        console.log("4. retryEmbeddings recovery PASS:", retryRes);

        console.log("ALL 2.6.5/2.6.6 ORCHESTRATION TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("DocumentProcessingService test failed:", error);
        throw error;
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