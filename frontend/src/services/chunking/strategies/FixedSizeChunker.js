import { ChunkingStrategy } from "../interfaces/ChunkingStrategy.js";

/**
 * Splits a single oversized span (e.g., a long unbroken URL) into smaller
 * character slices that each fit within `maxTokens`.
 */
function splitOversizedSpan(fullText, spanStart, spanEnd, maxTokens, tokenCounter) {
    const subSpans = [];
    let cursor = spanStart;

    while (cursor < spanEnd) {
        let low = cursor + 1;
        let high = spanEnd;
        let bestEnd = cursor + 1;

        while (low <= high) {
            const mid = Math.floor((low + high) / 2);
            const sliceTokens = tokenCounter.count(fullText.slice(cursor, mid));

            if (sliceTokens <= maxTokens) {
                bestEnd = mid;
                low = mid + 1;
            } else {
                high = mid - 1;
            }
        }

        const sliceText = fullText.slice(cursor, bestEnd);
        subSpans.push({
            start: cursor,
            end: bestEnd,
            tokenCount: tokenCounter.count(sliceText),
        });
        cursor = bestEnd;
    }

    return subSpans;
}

/**
 * Tokenizes a page into character-offset spans so chunks can be sliced
 * directly from the original page text without altering formatting.
 */
function buildPageSpans(pageText, chunkSize, tokenCounter) {
    const spans = [];

    for (const match of pageText.matchAll(/\S+\s*/g)) {
        const start = match.index;
        const end = start + match[0].length;
        const tokenCount = tokenCounter.count(match[0]);

        if (tokenCount > chunkSize) {
            spans.push(...splitOversizedSpan(pageText, start, end, chunkSize, tokenCounter));
        } else {
            spans.push({ start, end, tokenCount });
        }
    }

    return spans;
}

export class FixedSizeChunker extends ChunkingStrategy {
    chunk({ pages, tokenCounter, config }) {
        const { chunkSize, overlap, minChunkSize, maxChunkSize } = config;
        const allChunks = [];

        for (const page of pages) {
            if (!page?.text || !page.text.trim()) {
                continue;
            }

            const pageText = page.text;
            const spans = buildPageSpans(pageText, chunkSize, tokenCounter);
            if (spans.length === 0) {
                continue;
            }

            const pageChunks = [];
            let startIdx = 0;

            while (startIdx < spans.length) {
                const windowStartChar = spans[startIdx].start;
                let endIdx = startIdx;
                let lastValidEndIdx = startIdx;

                let runningTokens = 0;

                while (endIdx < spans.length) {
                    const nextTokens = runningTokens + spans[endIdx].tokenCount;
                    if (nextTokens <= chunkSize || endIdx === startIdx) {
                        runningTokens = nextTokens;
                        lastValidEndIdx = endIdx;
                        endIdx++;
                    } else {
                        break;
                    }
                }

                // Verify exact boundary once with tokenCounter.count() and trim back if subword merging pushed it over
                while (lastValidEndIdx > startIdx) {
                    const candidateText = pageText
                        .slice(windowStartChar, spans[lastValidEndIdx].end)
                        .trim();
                    if (tokenCounter.count(candidateText) <= chunkSize) break;
                    lastValidEndIdx--;
                }

                const windowEndChar = spans[lastValidEndIdx].end;
                const chunkText = pageText.slice(windowStartChar, windowEndChar).trim();
                const chunkTokens = tokenCounter.count(chunkText);

                if (chunkText.length > 0) {
                    pageChunks.push({
                        startChar: windowStartChar,
                        endChar: windowEndChar,
                        text: chunkText,
                        tokenCount: chunkTokens,
                        metadata: {
                            startPage: page.pageNumber,
                            endPage: page.pageNumber,
                            strategy: "fixed-sized",
                            splitLevel: "fixed-sized"
                        },
                    });
                }

                if (lastValidEndIdx >= spans.length - 1) {
                    break;
                }

                // Walk backward from lastValidEndIdx to retain `overlap` tokens.
                let overlapTokens = 0;
                let nextStartIdx = lastValidEndIdx + 1;

                while (nextStartIdx - 1 > startIdx) {
                    const candidateTokens =
                        overlapTokens + spans[nextStartIdx - 1].tokenCount;
                    if (candidateTokens > overlap) {
                        break;
                    }
                    overlapTokens = candidateTokens;
                    nextStartIdx--;
                }

                // Always advance at least one span to guarantee forward progress.
                startIdx = Math.max(nextStartIdx, startIdx + 1);
            }

            // Handle small final chunk without silently dropping content.
            if (pageChunks.length > 1) {
                const lastChunk = pageChunks[pageChunks.length - 1];
                if (lastChunk.tokenCount < minChunkSize) {
                    const prevChunk = pageChunks[pageChunks.length - 2];
                    const mergedText = pageText
                        .slice(prevChunk.startChar, lastChunk.endChar)
                        .trim();
                    const mergedTokenCount = tokenCounter.count(mergedText);

                    if (mergedTokenCount <= maxChunkSize) {
                        pageChunks[pageChunks.length - 2] = {
                            startChar: prevChunk.startChar,
                            endChar: lastChunk.endChar,
                            text: mergedText,
                            tokenCount: mergedTokenCount,
                            metadata: { ...prevChunk.metadata },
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