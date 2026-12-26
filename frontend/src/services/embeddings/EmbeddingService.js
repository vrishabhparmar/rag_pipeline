import { EmbeddingService as BaseEmbeddingService } from "./interfaces/EmbeddingService.js";

function assertNotAborted(signal) {
    if (signal?.aborted) {
        throw new DOMException("Processing cancelled", "AbortError");
    }
}

function validateVector(vector, expectedDimensions) {
    if (!Array.isArray(vector) || vector.length !== expectedDimensions) {
        throw new Error(`Invalid vector dimensions. Expected ${expectedDimensions}.`);
    }

    let sumSq = 0;
    for (let i = 0; i < vector.length; i++) {
        const val = vector[i];
        if (!Number.isFinite(val)) {
            throw new Error("Embedding vector contains non-finite values.");
        }
        sumSq += val * val;
    }

    const magnitude = Math.sqrt(sumSq);
    if (Math.abs(magnitude - 1) > 1e-2) {
        throw new Error(`Expected normalized vector (~1), got magnitude ${magnitude}.`);
    }
}

export class EmbeddingService extends BaseEmbeddingService {
    constructor({
        embeddingProvider,
        modelId,
        modelKey = "transformers/all-MiniLM-L6-v2",
        dimensions = 384,
        batchSize = 16,
        device = "wasm",
    }) {
        super();
        if (!embeddingProvider) {
            throw new Error("EmbeddingService requires an embeddingProvider.");
        }
        // validate modelID and batchSize
        if (!modelId || typeof modelId !== "string") {
            throw new Error("Embedding service requires a valid modelId");
        }
        if (!Number.isInteger(batchSize) || batchSize <= 0) {
            throw new Error("batchSize must be a positive integer.");
        }

        this.embeddingProvider = embeddingProvider;
        this.modelId = modelId;
        this.modelKey = modelKey;
        this.dimensions = dimensions;
        this.batchSize = batchSize;
        this.device = device;
    }

    async ensureInitialized() {
        if (this.embeddingProvider.status !== "ready") {
            await this.embeddingProvider.initialize({
                modelId: this.modelId,
                device: this.device,
            });
        }
    }

    async generateForChunks(chunks, { onProgress, onBatch, signal, modelKey = this.modelKey } = {}) {
        assertNotAborted(signal);

        if (!Array.isArray(chunks) || chunks.length === 0) {
            return [];
        }

        await this.ensureInitialized();
        assertNotAborted(signal);

        const allRecords = [];
        let processed = 0;

        for (let i = 0; i < chunks.length; i += this.batchSize) {
            assertNotAborted(signal);

            const batch = chunks.slice(i, i + this.batchSize);
            const texts = batch.map((c) => c.text);

            const vectors = await this.embeddingProvider.embed(texts, {
                batchSize: this.batchSize,
                allowTruncation: false,
            });

            if (!Array.isArray(vectors) || vectors.length !== batch.length) {
                throw new Error("Embedding count mismatch.");
            }

            const now = Date.now();
            const batchRecords = batch.map((chunk, idx) => {
                const vector = vectors[idx];
                validateVector(vector, this.dimensions);

                return {
                    id: `${chunk.id}::${modelKey}`,
                    chunkId: chunk.id,
                    projectId: chunk.projectId,
                    modelKey,
                    vector,
                    dimensions: this.dimensions,
                    normalized: true,
                    metadata: {
                        provider: "transformers",
                        modelId: this.modelId,
                        pooling: "mean",
                    },
                    createdAt: now,
                };
            });

            if (onBatch) {
                await onBatch(batchRecords);
            }

            allRecords.push(...batchRecords);
            processed += batch.length;

            onProgress?.({
                processed,
                total: chunks.length,
                percentage: Math.round((processed / chunks.length) * 100),
            });
        }

        return allRecords;
    }
}