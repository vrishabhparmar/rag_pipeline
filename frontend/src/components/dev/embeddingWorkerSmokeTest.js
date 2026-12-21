import { EmbeddingWorkerClient } from "../../services/workers/client/EmbeddingWorkerClient";
import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../../services/providers/implementations/embeddings/embeddingModelCatelog";

function assert(condition, message) {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
}

function getMagnitude(vector) {
    return Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
}

export async function testEmbeddingWorker() {
    const model = EMBEDDING_MODELS.find(
        (item) => item.id === DEFAULT_EMBEDDING_MODEL
    );

    let client = new EmbeddingWorkerClient();
    let secondClient = null;

    try {
        // 1 & 2. Initialize embedding model & observe progress
        const initProgressEvents = [];
        const initResult = await client.initialize(
            { modelId: model.modelId, device: "webgpu" },
            (progress) => {
                initProgressEvents.push(progress);
            }
        );

        assert(initResult?.status === "ready", "Worker did not report ready status.");
        assert(initProgressEvents.length > 0, "Expected at least one initialization progress event.");
        console.log("1-2. Initialized:", initResult, "| progress events:", initProgressEvents.length);

        // 3. Embed 3 texts -> returns 3 vectors
        const sampleTexts = [
            "RAG combines retrieval with language generation.",
            "Embeddings represent text as numerical vectors.",
            "The weather is sunny today.",
        ];
        const vectors3 = await client.embed(sampleTexts);
        assert(vectors3.length === 3, `Expected 3 vectors, got ${vectors3.length}.`);
        console.log("3. Embedded 3 texts ->", vectors3.length, "vectors");

        // 4. Check dimensions -> each vector has 384 values
        assert(
            vectors3.every((vec) => Array.isArray(vec) && vec.length === 384),
            "Expected every vector to have 384 dimensions."
        );
        console.log("4. Dimensions verified: 384");

        // 5. Check normalization -> magnitude ~ 1
        const magnitudes = vectors3.map(getMagnitude);
        assert(
            magnitudes.every((mag) => Math.abs(mag - 1) < 1e-3),
            `Expected normalized vectors (~1), got magnitudes: ${magnitudes.join(", ")}`
        );
        console.log("5. Magnitudes verified (~1):", magnitudes.map((m) => m.toFixed(6)));

        // 6. Embed 64 texts -> batching works with default 16
        const texts64 = Array.from(
            { length: 64 },
            (_, i) => `This is sample document chunk number ${i + 1}.`
        );
        const batchProgressEvents = [];
        const vectors64 = await client.embed(texts64, {
            onProgress: (progress) => batchProgressEvents.push(progress),
        });

        assert(vectors64.length === 64, `Expected 64 vectors, got ${vectors64.length}.`);
        assert(
            vectors64.every((vec) => vec.length === 384),
            "Expected all 64 vectors to have 384 dimensions."
        );
        console.log("6. Batch embed (64 texts, default batchSize=16) ->", vectors64.length, "vectors | progress events:", batchProgressEvents.length);

        // 7. Dispose -> worker terminates and client rejects further calls
        await client.dispose();
        assert(client.disposed === true, "Expected client.disposed to be true after dispose().");

        let rejectedAfterDispose = false;
        try {
            await client.embed(["Should fail after dispose"]);
        } catch {
            rejectedAfterDispose = true;
        }
        assert(rejectedAfterDispose, "Expected embed() after dispose() to reject.");
        console.log("7. Disposed cleanly and rejected post-dispose embed.");

        // 8. Initialize again -> a new worker can load the model
        secondClient = new EmbeddingWorkerClient();
        const reinitResult = await secondClient.initialize({
            modelId: model.modelId,
            device: "wasm",
        });
        assert(reinitResult?.status === "ready", "Second worker failed to initialize.");

        const reinitVectors = await secondClient.embed(["Re-initialization check."]);
        assert(
            reinitVectors.length === 1 && reinitVectors[0].length === 384,
            "Second worker failed to generate a 384-d embedding."
        );
        console.log("8. Re-initialized new worker and verified embedding.");

        return { passed: true };
    } finally {
        await client?.dispose();
        await secondClient?.dispose();
    }
}