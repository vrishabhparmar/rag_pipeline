import { FixedSizeChunker } from "./strategies/FixedSizeChunker.js";
import { validateChunkingConfig } from "./utils/validateChunkingConfig.js";
import { SentenceChunker } from "./strategies/SentenceChunker.js";
import { RecursiveChunker } from "./strategies/RecursiveChunker.js";
import { SemanticChunker, DEFAULT_SEMANTIC_CONFIG } from "./strategies/SemanticChunker.js";

const STRATEGIES = {
    "fixed-size": () => new FixedSizeChunker(),
    "sentence": () => new SentenceChunker(),
    "recursive": () => new RecursiveChunker(),
    "semantic": ({ embedTexts }) => new SemanticChunker({ embedTexts }),
};

export class ChunkingService {
    /**
     * Chunk extracted document pages using the configured strategy and TokenCounter.
     *
     * @param {{
     *   pages: Array<{ pageNumber: number, text: string }>,
     *   tokenCounter: import("./interfaces/tokenCounter").TokenCounter,
     *   config?: Object,
     *   documentRevisionId: string,
     *   projectId: string,
     *   modelMaxContentTokens?: number | null
     * }} params
     */
    async chunkDocument({
        pages,
        tokenCounter,
        config = {},
        documentRevisionId,
        projectId,
        chunkSetId = crypto.randomUUID(),
        modelMaxContentTokens = null,
        embedTexts = null,
        onProgress,
    }) {
        if (!Array.isArray(pages)) {
            throw new TypeError("pages must be an array.");
        }
        if (!tokenCounter) {
            throw new Error("A TokenCounter instance is required.");
        }
        if (!projectId) {
            throw new Error("projectId is required.");
        }
        if (!documentRevisionId) {
            throw new Error("documentRevisionId is required.");
        }

        const validatedConfig = validateChunkingConfig(config, {
            modelMaxContentTokens,
        });

        const createStrategy = STRATEGIES[validatedConfig.strategy];
        if (!createStrategy) {
            throw new Error(
                `Unsupported chunking strategy: "${validatedConfig.strategy}".`
            );
        }

        // Idempotent if already initialized.
        await tokenCounter.initialize();

        const startTime = performance.now();
        const strategy = createStrategy({ embedTexts });
        const rawChunks = await strategy.chunk({
            pages,
            tokenCounter,
            config: validatedConfig,
            onProgress
        });
        const processingDurationMs = Number(
            (performance.now() - startTime).toFixed(2)
        );

        //const chunkSetId = crypto.randomUUID();
        const createdAt = Date.now();

        const chunks = rawChunks.map((chunk, index) => ({
            id: crypto.randomUUID(),
            projectId,
            documentRevisionId,
            chunkSetId,
            position: index,
            text: chunk.text,
            tokenCount: chunk.tokenCount,
            metadata: chunk.metadata,
            createdAt,
        }));

        const tokenCounts = chunks.map((chunk) => chunk.tokenCount);
        const totalChunks = chunks.length;
        const totalTokens = tokenCounts.reduce((sum, count) => sum + count, 0);

        const statistics = {
            totalPages: pages.length,
            totalChunks,
            totalTokens,
            averageTokensPerChunk:
                totalChunks > 0 ? Number((totalTokens / totalChunks).toFixed(2)) : 0,
            minTokensPerChunk: totalChunks > 0 ? Math.min(...tokenCounts) : 0,
            maxTokensPerChunk: totalChunks > 0 ? Math.max(...tokenCounts) : 0,
            processingDurationMs,
        };

        return {
            chunks,
            statistics,
            config: {
                strategy: validatedConfig.strategy,
                chunkSize: validatedConfig.chunkSize,
                overlap: validatedConfig.overlap,
                minChunkSize: validatedConfig.minChunkSize,
                ...(validatedConfig.strategy === "semantic"
                    ? {
                        similarityThreshold:
                            validatedConfig.similarityThreshold ??
                            DEFAULT_SEMANTIC_CONFIG.similarityThreshold,
                        embeddingBatchSize:
                            validatedConfig.embeddingBatchSize ??
                            DEFAULT_SEMANTIC_CONFIG.embeddingBatchSize,
                        embeddingModel:
                            validatedConfig.embeddingModel ??
                            DEFAULT_SEMANTIC_CONFIG.embeddingModel,
                    }
                    : {}),
            },
        };
    }
}