import { TransformersEmbeddingProvider } from
    "../../services/providers/implementations/embeddings/TransformersEmbeddingProvider";

import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../../services/providers/implementations/embeddings/embeddingModelCatelog";

export async function benchmarkBatchSizes() {
    const model = EMBEDDING_MODELS.find(
        (item) => item.id === DEFAULT_EMBEDDING_MODEL
    );

    const provider = new TransformersEmbeddingProvider();

    const texts = Array.from(
        { length: 64 },
        (_, i) => `This is sample document chunk number ${i + 1}.`
    );

    const batchSizes = [1, 2, 4, 8, 16, 32, 64];

    try {
        await provider.initialize({
            modelId: model.modelId,
            device: "webgpu",
        });

        // Warm-up
        await provider.embed(texts.slice(0, 8));

        const results = [];

        for (const batchSize of batchSizes) {
            const start = performance.now();

            const embeddings = await provider.embed(texts, {
                batchSize,
            });

            const duration = performance.now() - start;

            results.push({
                batchSize,
                totalChunks: texts.length,
                durationMs: Number(duration.toFixed(2)),
                chunksPerSecond: Number(
                    (texts.length / (duration / 1000)).toFixed(2)
                ),
                vectorCount: embeddings.length,
            });
        }

        console.table(results);

        return results;
    } finally {
        await provider.dispose();
    }
}