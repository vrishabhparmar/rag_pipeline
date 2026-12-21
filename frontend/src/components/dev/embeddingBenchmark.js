import { TransformersEmbeddingProvider } from
    "../../services/providers/implementations/embeddings/TransformersEmbeddingProvider";

import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../../services/providers/implementations/embeddings/embeddingModelCatelog";

const texts = [
    "Retrieval augmented generation combines retrieval and language generation.",
    "Embeddings represent text as numerical vectors.",
    "Vector databases store and retrieve embeddings.",
    "Semantic search finds information based on meaning.",
    "Chunking divides documents into smaller pieces.",
    "Reranking improves the relevance of retrieved documents.",
    "A language model generates responses using contextual information.",
    "Cosine similarity measures the similarity between two vectors.",
];

async function benchmarkBackend(model, device) {
    const provider = new TransformersEmbeddingProvider();

    try {
        console.log(`Initializing ${device}...`);

        const loadStart = performance.now();

        await provider.initialize({
            modelId: model.modelId,
            device,
            onProgress: (progress) => {
                console.log(`${device}:`, progress);
            },
        });

        const loadTime = performance.now() - loadStart;

        // Warm-up: don't include initial execution in measurements.
        await provider.embed(texts);

        const iterations = 5;
        const durations = [];

        for (let i = 0; i < iterations; i++) {
            const start = performance.now();

            const embeddings = await provider.embed(texts);

            const duration = performance.now() - start;

            durations.push(duration);

            console.log(
                `${device} iteration ${i + 1}:`,
                duration.toFixed(2),
                "ms"
            );

            if (embeddings.length !== texts.length) {
                throw new Error("Unexpected embedding count.");
            }
        }

        const average =
            durations.reduce((sum, value) => sum + value, 0) /
            durations.length;

        return {
            device,
            loadTimeMs: Number(loadTime.toFixed(2)),
            averageInferenceMs: Number(average.toFixed(2)),
            textsPerSecond: Number(
                (texts.length / (average / 1000)).toFixed(2)
            ),
        };
    } finally {
        await provider.dispose();
    }
}

export async function benchmarkEmbeddings() {
    const model = EMBEDDING_MODELS.find(
        (item) => item.id === DEFAULT_EMBEDDING_MODEL
    );

    const results = [];

    for (const device of ["wasm", "webgpu"]) {
        try {
            const result = await benchmarkBackend(model, device);
            results.push(result);
        } catch (error) {
            console.error(`${device} benchmark failed:`, error);

            results.push({
                device,
                error: error.message,
            });
        }
    }

    console.table(results);

    return results;
}