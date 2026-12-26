import { db } from "../storage/db/schema.js";
import { validateGeneratedChunks } from "../chunking/utils/validateGeneratedChunks.js";

function assertNotAborted(signal) {
    if (signal?.aborted) {
        throw new DOMException("Processing cancelled", "AbortError");
    }
}

function buildChunkStats(chunks, generationDurationMs) {
    const tokenCounts = chunks.map((c) => c.tokenCount);
    const totalChunks = chunks.length;
    const totalTokens = tokenCounts.reduce((sum, n) => sum + n, 0);
    const totalCharacters = chunks.reduce((sum, c) => sum + c.text.length, 0);

    return {
        totalChunks,
        totalTokens,
        averageTokens: totalChunks > 0 ? Number((totalTokens / totalChunks).toFixed(2)) : 0,
        minTokens: totalChunks > 0 ? Math.min(...tokenCounts) : 0,
        maxTokens: totalChunks > 0 ? Math.max(...tokenCounts) : 0,
        totalCharacters,
        generationDurationMs,
    };
}

export class DocumentProcessingService {
    constructor({
        chunkSetRepository,
        chunkRepository,
        embeddingRepository,
        chunkingService,
        embeddingService,
        tokenCounter,
    }) {
        this.chunkSetRepository = chunkSetRepository;
        this.chunkRepository = chunkRepository;
        this.embeddingRepository = embeddingRepository;
        this.chunkingService = chunkingService;
        this.embeddingService = embeddingService;
        this.tokenCounter = tokenCounter;
    }

    emitProgress(onProgress, stage, status, progress, message) {
        onProgress?.({ stage, status, progress, message });
    }

    async processDocument({
        projectId,
        documentRevisionId,
        strategy,
        chunkingConfig = {},
        embeddingModelKey = this.embeddingService.modelKey,
        onProgress,
        signal,
    }) {
        assertNotAborted(signal);
        this.emitProgress(onProgress, "loading", "processing", null, "Loading document content");

        const content = await db.documentContents.get(documentRevisionId);
        if (!content) {
            throw new Error("Document content not found");
        }

        const chunkSetId = crypto.randomUUID();
        const chunkSet = await this.chunkSetRepository.create({
            id: chunkSetId,
            projectId,
            documentRevisionId,
            strategy,
            config: { ...chunkingConfig, strategy },
            embeddingModelKey,
        });

        let currentStage = "chunking";

        try {
            await this.chunkSetRepository.updateStatus(chunkSetId, "processing", {
                startedAt: Date.now(),
            });

            // 1. Chunking
            assertNotAborted(signal);
            this.emitProgress(onProgress, "chunking", "processing", null, "Generating chunks");

            const embedTexts =
                strategy === "semantic"
                    ? async (texts, batchSize) => {
                        await this.embeddingService.ensureInitialized();
                        return this.embeddingService.embeddingProvider.embed(texts, {
                            batchSize,
                            allowTruncation: false,
                        });
                    }
                    : null;

            const chunkResult = await this.chunkingService.chunkDocument({
                pages: content.pages,
                tokenCounter: this.tokenCounter,
                config: { ...chunkingConfig, strategy },
                documentRevisionId,
                projectId,
                chunkSetId,
                embedTexts,
            });

            // 2. Validation
            assertNotAborted(signal);
            currentStage = "chunk_validation";
            this.emitProgress(onProgress, currentStage, "processing", null, "Validating generated chunks");

            const validation = validateGeneratedChunks(chunkResult.chunks, {
                projectId,
                documentRevisionId,
                chunkSetId,
                maxChunkSize: chunkResult.config.maxChunkSize ?? 510,
                minChunkSize: chunkResult.config.minChunkSize ?? 30,
            });

            const stats = {
                ...buildChunkStats(chunkResult.chunks, chunkResult.statistics.processingDurationMs),
                warnings: validation.warnings,
            };

            // 3. Persist chunks
            assertNotAborted(signal);
            currentStage = "chunk_persistence";
            this.emitProgress(onProgress, currentStage, "processing", null, "Saving chunks");
            await this.chunkRepository.saveChunksForSet(chunkSetId, chunkResult.chunks, stats);

            // 4. Generate & persist embeddings batch-by-batch
            currentStage = "embedding";
            await this.chunkSetRepository.updateStatus(chunkSetId, "processing", {
                embeddingStatus: "processing",
            });

            await this.embeddingService.generateForChunks(chunkResult.chunks, {
                modelKey: embeddingModelKey,
                signal,
                onBatch: async (records) => {
                    await this.embeddingRepository.saveBatch(records);
                },
                onProgress: (progress) => {
                    this.emitProgress(onProgress, "embedding", "processing", progress, "Generating embeddings");
                },
            });

            // 5. Verify completeness
            currentStage = "verification";
            this.emitProgress(onProgress, currentStage, "processing", null, "Verifying stored data");
            assertNotAborted(signal)
            await this.verifyCompletion(chunkSetId, embeddingModelKey);

            await this.chunkSetRepository.markCompleted(chunkSetId, stats, {
                embeddingModelKey,
            });
            this.emitProgress(onProgress, "completed", "completed", { processed: chunkResult.chunks.length, total: chunkResult.chunks.length, percentage: 100 }, "Document processing completed");

            return {
                chunkSetId,
                chunkCount: chunkResult.chunks.length,
                stats,
            };
        } catch (error) {
            if (error?.name === "AbortError") {
                await this.chunkSetRepository.markCancelled(chunkSetId, currentStage, {
                    embeddingStatus: currentStage === "embedding" ? "cancelled" : chunkSet.embeddingStatus,
                });
                this.emitProgress(onProgress, "cancelled", "cancelled", null, "Processing cancelled");
            } else {
                await this.chunkSetRepository.markFailed(chunkSetId, error, currentStage, {
                    embeddingStatus: currentStage === "embedding" ? "failed" : chunkSet.embeddingStatus,
                });
                this.emitProgress(onProgress, "failed", "failed", null, error.message);
            }
            throw error;
        }
    }

    async retryEmbeddings({
        chunkSetId,
        embeddingModelKey = this.embeddingService.modelKey,
        onProgress,
        signal,
    }) {
        assertNotAborted(signal);

        const chunkSet = await this.chunkSetRepository.getById(chunkSetId);
        if (!chunkSet) {
            throw new Error(`Chunk set not found: ${chunkSetId}`);
        }

        const chunks = await this.chunkRepository.getByChunkSet(chunkSetId);
        const existing = await this.embeddingRepository.getByChunkIdsAndModel(
            chunks.map((c) => c.id),
            embeddingModelKey
        );
        const existingChunkIds = new Set(existing.map((e) => e.chunkId));
        const missingChunks = chunks.filter((c) => !existingChunkIds.has(c.id));

        try {
            await this.chunkSetRepository.updateStatus(chunkSetId, "processing", {
                embeddingStatus: "processing",
            });

            if (missingChunks.length > 0) {
                await this.embeddingService.generateForChunks(missingChunks, {
                    modelKey: embeddingModelKey,
                    signal,
                    onBatch: async (records) => {
                        await this.embeddingRepository.saveBatch(records);
                    },
                    onProgress: (progress) => {
                        this.emitProgress(onProgress, "embedding", "processing", progress, "Retrying missing embeddings");
                    },
                });
            }

            await this.verifyCompletion(chunkSetId, embeddingModelKey);
            await this.chunkSetRepository.markCompleted(chunkSetId, chunkSet.stats, {
                embeddingModelKey,
            });

            return {
                chunkSetId,
                retriedCount: missingChunks.length,
                totalChunks: chunks.length,
            };
        } catch (error) {
            if (error?.name === "AbortError") {
                await this.chunkSetRepository.markCancelled(chunkSetId, "embedding", {
                    embeddingStatus: "cancelled",
                });
            } else {
                await this.chunkSetRepository.markFailed(chunkSetId, error, "embedding", {
                    embeddingStatus: "failed",
                });
            }
            throw error;
        }
    }

    async verifyCompletion(chunkSetId, modelKey) {
        const chunks = await this.chunkRepository.getByChunkSet(chunkSetId);
        const embeddings = await this.embeddingRepository.getByChunkIdsAndModel(
            chunks.map((c) => c.id),
            modelKey
        );

        if (embeddings.length !== chunks.length) {
            throw new Error(
                `Verification failed: ${embeddings.length}/${chunks.length} embeddings persisted for model ${modelKey}.`
            );
        }
    }
}