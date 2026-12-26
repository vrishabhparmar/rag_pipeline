import { ChunkingStrategy } from "../interfaces/ChunkingStrategy.js";
import { FixedSizeChunker } from "./FixedSizeChunker.js";
import { splitIntoSentences } from "../utils/splitIntoSentences.js";

/**
 * Select trailing complete sentences whose combined token count stays within `overlapTarget`
 * and leaves room for `nextSentenceTokens` within `chunkSize`.
 */
function getOverlapSentences(sentences, overlapTarget, nextSentenceTokens, chunkSize) {
    if (overlapTarget <= 0 || sentences.length === 0) {
        return [];
    }

    const selected = [];
    let overlapTokens = 0;

    for (let i = sentences.length - 1; i >= 0; i--) {
        const candidate = sentences[i];
        const nextOverlapTokens = overlapTokens + candidate.tokenCount;

        if (nextOverlapTokens > overlapTarget) {
            break;
        }

        if (nextOverlapTokens + nextSentenceTokens > chunkSize) {
            break;
        }

        selected.unshift(candidate);
        overlapTokens = nextOverlapTokens;
    }

    return selected;
}

export class SentenceChunker extends ChunkingStrategy {
    constructor() {
        super();
        this.fallbackChunker = new FixedSizeChunker();
    }

    chunk({ pages, tokenCounter, config }) {
        const { chunkSize, overlap, minChunkSize, maxChunkSize } = config;
        const allChunks = [];

        for (const page of pages) {
            if (!page?.text || !page.text.trim()) {
                continue;
            }

            const pageText = page.text;
            const rawSentences = splitIntoSentences(pageText);
            if (rawSentences.length === 0) {
                continue;
            }

            const sentences = rawSentences.map((sentence) => ({
                ...sentence,
                tokenCount: tokenCounter.count(sentence.text.trim()),
            }));

            const pageChunks = [];
            let currentSentences = [];

            const finalizeCurrentChunk = () => {
                if (currentSentences.length === 0) return;

                const startOffset = currentSentences[0].startOffset;
                const endOffset = currentSentences[currentSentences.length - 1].endOffset;
                const text = pageText.slice(startOffset, endOffset).trim();

                if (text.length > 0) {
                    pageChunks.push({
                        startOffset,
                        endOffset,
                        text,
                        tokenCount: tokenCounter.count(text),
                        metadata: {
                            startPage: page.pageNumber,
                            endPage: page.pageNumber,
                            strategy: "sentence",
                            splitLevel: "sentence",
                            sentenceSplit: false,
                        },
                    });
                }
            };

            for (const sentence of sentences) {
                // Case 1: Single sentence exceeds chunkSize -> fallback to FixedSizeChunker
                if (sentence.tokenCount > chunkSize) {
                    finalizeCurrentChunk();
                    currentSentences = [];

                    const sentenceText = pageText
                        .slice(sentence.startOffset, sentence.endOffset)
                        .trim();

                    const fallbackChunks = this.fallbackChunker.chunk({
                        pages: [{ pageNumber: page.pageNumber, text: sentenceText }],
                        tokenCounter,
                        config,
                    });

                    for (const fbChunk of fallbackChunks) {
                        const localIdx = pageText.indexOf(fbChunk.text, sentence.startOffset);
                        const startOffset = localIdx !== -1 ? localIdx : sentence.startOffset;
                        const endOffset = startOffset + fbChunk.text.length;

                        pageChunks.push({
                            startOffset,
                            endOffset,
                            text: fbChunk.text,
                            tokenCount: fbChunk.tokenCount,
                            metadata: {
                                ...fbChunk.metadata,
                                sentenceSplit: true,
                            },
                        });
                    }
                    continue;
                }

                // Case 2: Normal sentence grouping
                const candidateText =
                    currentSentences.length === 0
                        ? sentence.text.trim()
                        : pageText
                            .slice(currentSentences[0].startOffset, sentence.endOffset)
                            .trim();

                const candidateTokens = tokenCounter.count(candidateText);

                if (candidateTokens <= chunkSize) {
                    currentSentences.push(sentence);
                } else {
                    finalizeCurrentChunk();
                    currentSentences = getOverlapSentences(
                        currentSentences,
                        overlap,
                        sentence.tokenCount,
                        chunkSize
                    );
                    currentSentences.push(sentence);
                }
            }

            finalizeCurrentChunk();

            // Handle small final chunk without silently dropping or duplicating content
            if (pageChunks.length > 1) {
                const lastChunk = pageChunks[pageChunks.length - 1];
                if (lastChunk.tokenCount < minChunkSize) {
                    const prevChunk = pageChunks[pageChunks.length - 2];
                    const mergedText = pageText
                        .slice(prevChunk.startOffset, lastChunk.endOffset)
                        .trim();
                    const mergedTokenCount = tokenCounter.count(mergedText);

                    if (mergedTokenCount <= maxChunkSize) {
                        pageChunks[pageChunks.length - 2] = {
                            startOffset: prevChunk.startOffset,
                            endOffset: lastChunk.endOffset,
                            text: mergedText,
                            tokenCount: mergedTokenCount,
                            metadata: {
                                ...prevChunk.metadata,
                                sentenceSplit:
                                    prevChunk.metadata.sentenceSplit ||
                                    lastChunk.metadata.sentenceSplit,
                            },
                        };
                        pageChunks.pop();
                    } else {
                        lastChunk.metadata.warning =
                            `Final chunk (${lastChunk.tokenCount} tokens) is below minChunkSize (${minChunkSize}) and could not be merged without exceeding maxChunkSize (${maxChunkSize}).`;
                    }
                }
            }

            for (const { text, tokenCount, metadata } of pageChunks) {
                allChunks.push({ text, tokenCount, metadata });
            }
        }

        return allChunks;
    }
}