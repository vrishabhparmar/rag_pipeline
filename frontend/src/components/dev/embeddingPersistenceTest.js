import { db } from "../../services/storage/db/schema";
import { EmbeddingRepository } from "../../services/storage/db/repositories/EmbeddingRepository";
import { EmbeddingService } from "../../services/embeddings/EmbeddingService";
import { TransformersEmbeddingProvider } from "../../services/providers/implementations/embeddings/TransformersEmbeddingProvider";
import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../../services/providers/implementations/embeddings/embeddingModelCatelog";

function assert(condition, message) {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
}

function makeChunks(count, projectId, prefix) {
    return Array.from({ length: count }, (_, i) => ({
        id: `${prefix}-chunk-${i + 1}`,
        projectId,
        text: `Embedding persistence test chunk ${i + 1}.`,
    }));
}

export async function testEmbeddingPersistence() {
    const model = EMBEDDING_MODELS.find((m) => m.id === DEFAULT_EMBEDDING_MODEL);
    const repo = new EmbeddingRepository();
    const provider = new TransformersEmbeddingProvider();

    const modelKeyA = "transformers/all-MiniLM-L6-v2";
    const modelKeyB = "transformers/all-MiniLM-L6-v2-alt";
    const projectId = `proj-ep-${Date.now()}`;
    const chunks = makeChunks(20, projectId, `ep-${Date.now()}`);
    const chunkIds = chunks.map((c) => c.id);

    try {
        const service = new EmbeddingService({
            embeddingProvider: provider,
            modelId: model.modelId,
            modelKey: modelKeyA,
            dimensions: 384,
            batchSize: 16,
            device: "wasm",
        });

        // 1. Persist first 2 chunks & verify IndexedDB serialization
        const initialRecords = await service.generateForChunks(chunks.slice(0, 2));
        await repo.saveBatch(initialRecords);

        const fetched0 = await repo.getByChunkAndModel(chunks[0].id, modelKeyA);
        assert(Boolean(fetched0), "Expected persisted embedding record");
        assert(fetched0.vector.length === 384, "Expected 384 dimensions after IndexedDB round-trip");
        assert(
            fetched0.vector.every((val, idx) => Math.abs(val - initialRecords[0].vector[idx]) < 1e-7),
            "Vector values altered during IndexedDB serialization"
        );
        console.log("1. Persist & IndexedDB serialization PASS");

        // 2. Uniqueness constraint &[chunkId+modelKey] rejects different ID for same pair
        let constraintFailed = false;
        try {
            await db.embeddings.add({
                ...initialRecords[0],
                id: crypto.randomUUID(), // Different primary key, same [chunkId+modelKey]
            });
        } catch {
            constraintFailed = true;
        }
        assert(constraintFailed, "Expected unique [chunkId+modelKey] index to reject duplicate");
        console.log("2. Uniqueness constraint PASS");

        // 3. Retry with saveBatch (bulkPut + stable ID) does not create duplicates
        await repo.saveBatch(initialRecords);
        const fetchedAfterRetry = await repo.getByChunkIdsAndModel(
            chunks.slice(0, 2).map((c) => c.id),
            modelKeyA
        );
        assert(fetchedAfterRetry.length === 2, `Expected 2 records after retry, got ${fetchedAfterRetry.length}`);
        console.log("3. Idempotent saveBatch retry PASS");

        // 4. Different modelKey creates separate records for the same chunkId
        const altRecords = await service.generateForChunks(chunks.slice(0, 1), {
            modelKey: modelKeyB,
        });
        await repo.saveBatch(altRecords);

        const recA = await repo.getByChunkAndModel(chunks[0].id, modelKeyA);
        const recB = await repo.getByChunkAndModel(chunks[0].id, modelKeyB);
        assert(Boolean(recA) && Boolean(recB) && recA.id !== recB.id, "Expected separate records per modelKey");
        console.log("4. Separate records per modelKey PASS");

        // 5. Simulate batch failure on 20 chunks -> keep batch 1 (16), retry missing (4)
        const retryChunks = makeChunks(20, projectId, `ep-retry-${Date.now()}`);
        const retryIds = retryChunks.map((c) => c.id);
        chunkIds.push(...retryIds);

        let batchNum = 0;
        let simulatedFailure = false;
        try {
            await service.generateForChunks(retryChunks, {
                onBatch: async (batchRecords) => {
                    batchNum++;
                    if (batchNum === 2) {
                        throw new Error("Simulated batch 2 failure");
                    }
                    await repo.saveBatch(batchRecords);
                },
            });
        } catch {
            simulatedFailure = true;
        }
        assert(simulatedFailure, "Expected simulated failure on batch 2");

        const persistedBeforeRetry = await repo.getByChunkIdsAndModel(retryIds, modelKeyA);
        assert(persistedBeforeRetry.length === 16, `Expected 16 saved before failure, got ${persistedBeforeRetry.length}`);

        const existingSet = new Set(persistedBeforeRetry.map((r) => r.chunkId));
        const missingChunks = retryChunks.filter((c) => !existingSet.has(c.id));
        assert(missingChunks.length === 4, `Expected 4 missing chunks, got ${missingChunks.length}`);

        await service.generateForChunks(missingChunks, {
            onBatch: async (batchRecords) => {
                await repo.saveBatch(batchRecords);
            },
        });

        const persistedAfterRetry = await repo.getByChunkIdsAndModel(retryIds, modelKeyA);
        assert(persistedAfterRetry.length === 20, `Expected all 20 after retry, got ${persistedAfterRetry.length}`);
        console.log("5. Partial failure & missing-only retry PASS");

        console.log("ALL 2.6.4 EMBEDDING PERSISTENCE TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("Embedding persistence test failed:", error);
        throw error;
    } finally {
        const allKeys = [
            ...chunkIds.map((id) => `${id}::${modelKeyA}`),
            ...chunkIds.map((id) => `${id}::${modelKeyB}`),
        ];
        await db.embeddings.bulkDelete(allKeys).catch(() => { });
        await provider.dispose();
    }
}