import { ChunkingStrategy } from "../interfaces/ChunkingStrategy.js";
import { FixedSizeChunker } from "./FixedSizeChunker.js";
import { splitIntoSentences } from "../utils/splitIntoSentences.js";
import { cosineSimilarity } from "../utils/cosineSimilarity.js";

export const DEFAULT_SEMANTIC_CONFIG = {
    similarityThreshold: 0.55,
    embeddingBatchSize: 16,
    embeddingModel: "all-MiniLM-L6-v2",
};

export class SemanticChunker extends ChunkingStrategy {
    /**
     * @param {{
     *   embedTexts: (texts: string[], batchSize?: number) => Promise<number[][]>
     * }} params
     */
    constructor({ embedTexts } = {}) {
        super();

        if (typeof embedTexts !== "function") {
            throw new Error("SemanticChunker requires an embedTexts function.");
        }

        this.embedTexts = embedTexts;
        this.fallbackChunker = new FixedSizeChunker();
    }

    async chunk({ pages, tokenCounter, config, onProgress }) {
        const options = {
            ...DEFAULT_SEMANTIC_CONFIG,
            ...config,
        };

        const chunks = [];

        for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
            const page = pages[pageIndex];

            if (!page?.text || !page.text.trim()) {
                onProgress?.({
                    stage: "semantic-chunking",
                    completed: pageIndex + 1,
                    total: pages.length,
                });
                continue;
            }

            const units = this.createSentenceUnits(
                page.text,
                page.pageNumber,
                tokenCounter,
                options
            );

            if (units.length === 0) {
                continue;
            }

            const embeddings = await this.generateEmbeddings(units, options);
            const similarities = this.calculateSimilarities(embeddings);

            const pageGroups = this.createSemanticGroups({
                pageText: page.text,
                units,
                similarities,
                tokenCounter,
                options,
            });

            for (const group of pageGroups) {
                const text = page.text.slice(group.startOffset, group.endOffset).trim();
                if (!text) continue;

                const tokenCount = tokenCounter.count(text);
                if (tokenCount > options.maxChunkSize) {
                    throw new Error(
                        `Semantic chunk exceeded maxChunkSize (${tokenCount} > ${options.maxChunkSize}).`
                    );
                }

                chunks.push({
                    text,
                    tokenCount,
                    metadata: {
                        startPage: page.pageNumber,
                        endPage: page.pageNumber,
                        strategy: "semantic",
                        splitLevel: "semantic",
                        sentenceSplit: group.sentenceSplit,
                        similarityBeforeBoundary: group.similarityBeforeBoundary ?? null,
                    },
                });
            }

            onProgress?.({
                stage: "semantic-chunking",
                completed: pageIndex + 1,
                total: pages.length,
            });
        }

        return chunks;
    }

    createSentenceUnits(pageText, pageNumber, tokenCounter, options) {
        const sentences = splitIntoSentences(pageText);
        const units = [];

        for (const sentence of sentences) {
            const trimmed = sentence.text.trim();
            if (!trimmed) continue;

            const leading = sentence.text.indexOf(trimmed);
            const startOffset = sentence.startOffset + leading;
            const endOffset = startOffset + trimmed.length;
            const tokenCount = tokenCounter.count(trimmed);

            if (tokenCount <= options.maxChunkSize) {
                units.push({
                    text: trimmed,
                    startOffset,
                    endOffset,
                    pageNumber,
                    tokenCount,
                    sentenceSplit: false,
                });
            } else {
                // Split oversized sentence before embedding so the worker never truncates it.
                const fallbackPieces = this.fallbackChunker.chunk({
                    pages: [{ pageNumber, text: trimmed }],
                    tokenCounter,
                    config: { ...options, overlap: 0 },
                });

                let searchFrom = startOffset;
                for (const piece of fallbackPieces) {
                    const idx = pageText.indexOf(piece.text, searchFrom);
                    const pieceStart = idx !== -1 ? idx : searchFrom;
                    const pieceEnd = pieceStart + piece.text.length;
                    searchFrom = pieceEnd;

                    units.push({
                        text: piece.text,
                        startOffset: pieceStart,
                        endOffset: pieceEnd,
                        pageNumber,
                        tokenCount: piece.tokenCount,
                        sentenceSplit: true,
                    });
                }
            }
        }

        return units;
    }

    async generateEmbeddings(units, options) {
        const embeddings = [];
        const batchSize = options.embeddingBatchSize;

        for (let i = 0; i < units.length; i += batchSize) {
            const batch = units.slice(i, i + batchSize);
            const vectors = await this.embedTexts(
                batch.map((unit) => unit.text),
                batchSize
            );

            if (!Array.isArray(vectors) || vectors.length !== batch.length) {
                throw new Error("Embedding result count does not match sentence count.");
            }

            for (const vector of vectors) {
                if (!Array.isArray(vector) || vector.length !== 384) {
                    throw new Error("Invalid sentence embedding dimensions. Expected 384.");
                }
                embeddings.push(vector);
            }
        }

        return embeddings;
    }

    calculateSimilarities(embeddings) {
        const similarities = [];
        for (let i = 0; i < embeddings.length - 1; i++) {
            similarities.push(cosineSimilarity(embeddings[i], embeddings[i + 1]));
        }
        return similarities;
    }

    createSemanticGroups({ pageText, units, similarities, tokenCounter, options }) {
        const groups = [];
        let startIndex = 0;
        let currentTokens = 0;
        let pendingBoundarySimilarity = null;

        for (let i = 0; i < units.length; i++) {
            const candidateText = pageText
                .slice(units[startIndex].startOffset, units[i].endOffset)
                .trim();
            const candidateTokens = tokenCounter.count(candidateText);

            const semanticBoundary =
                i > startIndex &&
                similarities[i - 1] < options.similarityThreshold &&
                currentTokens >= options.minChunkSize;

            const sizeBoundary =
                i > startIndex && candidateTokens > options.chunkSize;

            if (semanticBoundary || sizeBoundary) {
                groups.push({
                    startIndex,
                    endIndex: i - 1,
                    similarityBeforeBoundary: pendingBoundarySimilarity,
                });

                startIndex = i;
                currentTokens = units[i].tokenCount;
                pendingBoundarySimilarity = semanticBoundary ? similarities[i - 1] : null;
            } else {
                currentTokens = candidateTokens;
            }
        }

        if (startIndex < units.length) {
            groups.push({
                startIndex,
                endIndex: units.length - 1,
                similarityBeforeBoundary: pendingBoundarySimilarity,
            });
        }

        // Apply sentence-level overlap across boundaries without exceeding maxChunkSize.
        const overlappedGroups = [];

        for (let i = 0; i < groups.length; i++) {
            const group = groups[i];
            let effectiveStart = group.startIndex;

            if (i > 0 && options.overlap > 0) {
                let overlapTokens = 0;
                let candidateStart = group.startIndex - 1;

                while (candidateStart >= 0 && overlapTokens < options.overlap) {
                    overlapTokens += units[candidateStart].tokenCount;
                    candidateStart--;
                }

                effectiveStart = candidateStart + 1;
            }

            let text = pageText
                .slice(units[effectiveStart].startOffset, units[group.endIndex].endOffset)
                .trim();
            let tokenCount = tokenCounter.count(text);

            while (tokenCount > options.maxChunkSize && effectiveStart < group.startIndex) {
                effectiveStart++;
                text = pageText
                    .slice(units[effectiveStart].startOffset, units[group.endIndex].endOffset)
                    .trim();
                tokenCount = tokenCounter.count(text);
            }

            if (tokenCount > options.maxChunkSize) {
                throw new Error("Semantic chunk exceeded maxChunkSize after overlap handling.");
            }

            const hasSplitUnit = units
                .slice(effectiveStart, group.endIndex + 1)
                .some((u) => u.sentenceSplit);

            overlappedGroups.push({
                startOffset: units[effectiveStart].startOffset,
                endOffset: units[group.endIndex].endOffset,
                similarityBeforeBoundary: group.similarityBeforeBoundary,
                sentenceSplit: hasSplitUnit,
            });
        }

        return overlappedGroups;
    }
}