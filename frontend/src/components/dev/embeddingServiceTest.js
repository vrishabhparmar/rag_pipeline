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

function makeChunks(count, projectId = "proj-emb-test") {
    return Array.from({ length: count }, (_, i) => ({
        id: `chunk-${i + 1}`,
        projectId,
        text: `Sample chunk ${i + 1} for embedding generation and vector validation.`,
    }));
}

function getMagnitude(vector) {
    return Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
}

export async function testEmbeddingService() {
    const model = EMBEDDING_MODELS.find((m) => m.id === DEFAULT_EMBEDDING_MODEL);
    const provider = new TransformersEmbeddingProvider();
    const service = new EmbeddingService({
        embeddingProvider: provider,
        modelId: model.modelId,
        modelKey: "transformers/all-MiniLM-L6-v2",
        dimensions: 384,
        batchSize: 16,
        device: "wasm",
    });

    try {
        // 1. Generate embedding for 1 chunk (auto-initializes provider)
        const records1 = await service.generateForChunks(makeChunks(1));
        assert(records1.length === 1, `Expected 1 record, got ${records1.length}`);
        assert(records1[0].id === "chunk-1::transformers/all-MiniLM-L6-v2", "Stable ID mismatch");
        assert(records1[0].vector.length === 384, "Expected 384 dimensions");
        assert(records1[0].vector.every(Number.isFinite), "Expected finite vector values");
        assert(Math.abs(getMagnitude(records1[0].vector) - 1) < 1e-2, "Expected normalized vector");
        console.log("1. Single chunk embedding PASS");

        // 2. Generate embeddings for exact batch of 16
        const records16 = await service.generateForChunks(makeChunks(16));
        assert(records16.length === 16, `Expected 16 records, got ${records16.length}`);
        console.log("2. Batch of 16 PASS");

        // 3. Generate embeddings for > 16 chunks (20 -> batches of 16 + 4) & check progress
        const progressEvents = [];
        const batchSizes = [];
        const records20 = await service.generateForChunks(makeChunks(20), {
            onBatch: async (batchRecords) => {
                batchSizes.push(batchRecords.length);
            },
            onProgress: (p) => {
                progressEvents.push(p);
            },
        });

        assert(records20.length === 20, `Expected 20 records, got ${records20.length}`);
        assert(
            batchSizes.length === 2 && batchSizes[0] === 16 && batchSizes[1] === 4,
            `Expected batch sizes [16, 4], got [${batchSizes.join(", ")}]`
        );
        assert(
            progressEvents.length === 2 &&
            progressEvents[0].processed === 16 &&
            progressEvents[0].percentage === 80 &&
            progressEvents[1].processed === 20 &&
            progressEvents[1].percentage === 100,
            `Unexpected progress events: ${JSON.stringify(progressEvents)}`
        );
        console.log("3. >16 chunks batching & progress PASS");

        // 4. Cancellation between batches via AbortSignal
        const controller = new AbortController();
        let batchesCompleted = 0;
        let aborted = false;

        try {
            await service.generateForChunks(makeChunks(20), {
                signal: controller.signal,
                onBatch: async () => {
                    batchesCompleted++;
                    controller.abort(); // Abort right after batch 1
                },
            });
        } catch (error) {
            aborted = error?.name === "AbortError";
        }
        assert(aborted && batchesCompleted === 1, "Expected AbortError after batch 1");
        console.log("4. Cancellation between batches PASS");

        // 5. Reject invalid vectors (wrong dimensions / NaN / unnormalized)
        const badVectorCases = [
            { name: "wrong dimensions", vec: [1, 0, 0] },
            { name: "NaN value", vec: [NaN, ...new Array(383).fill(0)] },
            { name: "unnormalized", vec: [2, ...new Array(383).fill(0)] },
        ];

        for (const testCase of badVectorCases) {
            const mockService = new EmbeddingService({
                embeddingProvider: {
                    status: "ready",
                    embed: async () => [testCase.vec],
                },
                modelId: model.modelId,
            });

            let rejected = false;
            try {
                await mockService.generateForChunks(makeChunks(1));
            } catch {
                rejected = true;
            }
            assert(rejected, `Expected rejection for ${testCase.name}`);
        }
        console.log("5. Vector validation guards PASS");

        console.log("ALL 2.6.3 EMBEDDING SERVICE TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("EmbeddingService test failed:", error);
        throw error;
    } finally {
        await provider.dispose();
    }
}