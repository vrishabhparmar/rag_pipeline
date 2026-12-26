import { ChunkingStrategy } from "../interfaces/ChunkingStrategy.js";
import { FixedSizeChunker } from "./FixedSizeChunker.js";
import { splitIntoParagraphs } from "../utils/splitIntoParagraphs.js";
import { splitIntoSentences } from "../utils/splitIntoSentences.js";

const MAX_RECURSION_DEPTH = 10;

const SPLIT_LEVELS = ["paragraph", "line", "sentence", "word", "token"];

const LEVEL_RANK = {
    heading: 0,
    paragraph: 1,
    line: 2,
    sentence: 3,
    word: 4,
    token: 5,
};

function splitByRegex(text, baseOffset, regex) {
    const pieces = [];
    let cursor = 0;

    const pushSlice = (rawStart, rawEnd) => {
        const raw = text.slice(rawStart, rawEnd);
        if (!raw.trim()) return;

        const leading = raw.match(/^\s*/)?.[0].length ?? 0;
        const trailing = raw.match(/\s*$/)?.[0].length ?? 0;
        const startOffset = baseOffset + rawStart + leading;
        const endOffset = baseOffset + rawEnd - trailing;

        pieces.push({
            startOffset,
            endOffset,
            text: text.slice(rawStart + leading, rawEnd - trailing),
        });
    };

    for (const match of text.matchAll(regex)) {
        pushSlice(cursor, match.index);
        cursor = match.index + match[0].length;
    }
    pushSlice(cursor, text.length);

    return pieces;
}

function splitAtLevel(segmentText, baseOffset, level) {
    switch (level) {
        case "paragraph":
            return splitIntoParagraphs(segmentText).map((p) => ({
                text: p.text,
                startOffset: baseOffset + p.startOffset,
                endOffset: baseOffset + p.endOffset,
            }));

        case "line":
            return splitByRegex(segmentText, baseOffset, /\r?\n+/g);

        case "sentence":
            return splitIntoSentences(segmentText).map((s) => {
                const trimmed = s.text.trim();
                const leading = s.text.indexOf(trimmed);
                const startOffset = baseOffset + s.startOffset + leading;
                return {
                    text: trimmed,
                    startOffset,
                    endOffset: startOffset + trimmed.length,
                };
            });

        case "word":
            return Array.from(segmentText.matchAll(/\S+/g)).map((m) => ({
                text: m[0],
                startOffset: baseOffset + m.index,
                endOffset: baseOffset + m.index + m[0].length,
            }));

        default:
            return [];
    }
}

function getOverlapPieces(pieces, overlapTarget, nextPieceTokens, chunkSize) {
    if (overlapTarget <= 0 || pieces.length === 0) {
        return [];
    }

    const selected = [];
    let overlapTokens = 0;

    for (let i = pieces.length - 1; i >= 0; i--) {
        const candidate = pieces[i];
        const nextOverlap = overlapTokens + candidate.tokenCount;

        if (nextOverlap > overlapTarget) break;
        if (nextOverlap + nextPieceTokens > chunkSize) break;

        selected.unshift(candidate);
        overlapTokens = nextOverlap;
    }

    return selected;
}

function getDeepestLevel(pieces) {
    let deepest = "paragraph";
    for (const p of pieces) {
        if ((LEVEL_RANK[p.splitLevel] ?? 0) > (LEVEL_RANK[deepest] ?? 0)) {
            deepest = p.splitLevel;
        }
    }
    return deepest;
}

export class RecursiveChunker extends ChunkingStrategy {
    constructor() {
        super();
        this.fallbackChunker = new FixedSizeChunker();
    }

    splitWithFallback(pageText, startOffset, endOffset, pageNumber, tokenCounter, config) {
        const segmentText = pageText.slice(startOffset, endOffset);
        const fallbackChunks = this.fallbackChunker.chunk({
            pages: [{ pageNumber, text: segmentText }],
            tokenCounter,
            config: { ...config, overlap: 0 },
        });

        let searchFrom = startOffset;
        return fallbackChunks.map((fb) => {
            const idx = pageText.indexOf(fb.text, searchFrom);
            const pieceStart = idx !== -1 ? idx : searchFrom;
            const pieceEnd = pieceStart + fb.text.length;
            searchFrom = pieceEnd;

            return {
                text: fb.text,
                startOffset: pieceStart,
                endOffset: pieceEnd,
                tokenCount: fb.tokenCount,
                splitLevel: "token",
            };
        });
    }

    splitRecursively({
        pageText,
        startOffset,
        endOffset,
        levelIndex,
        depth,
        pageNumber,
        tokenCounter,
        config,
        parentLevel = "paragraph",
    }) {
        const segmentText = pageText.slice(startOffset, endOffset);
        if (!segmentText.trim()) {
            return [];
        }

        const tokenCount = tokenCounter.count(segmentText);
        if (tokenCount <= config.chunkSize) {
            return [
                {
                    text: segmentText,
                    startOffset,
                    endOffset,
                    tokenCount,
                    splitLevel: parentLevel,
                },
            ];
        }

        if (depth >= MAX_RECURSION_DEPTH || levelIndex >= SPLIT_LEVELS.length - 1) {
            return this.splitWithFallback(
                pageText,
                startOffset,
                endOffset,
                pageNumber,
                tokenCounter,
                config
            );
        }

        const currentLevel = SPLIT_LEVELS[levelIndex];
        const subPieces = splitAtLevel(segmentText, startOffset, currentLevel);

        // No-progress guard: if this level didn't split into >= 2 pieces, advance to next level.
        if (
            subPieces.length <= 1 &&
            (subPieces.length === 0 ||
                (subPieces[0].startOffset === startOffset &&
                    subPieces[0].endOffset === endOffset))
        ) {
            return this.splitRecursively({
                pageText,
                startOffset,
                endOffset,
                levelIndex: levelIndex + 1,
                depth: depth + 1,
                pageNumber,
                tokenCounter,
                config,
                parentLevel,
            });
        }

        const results = [];
        for (const piece of subPieces) {
            results.push(
                ...this.splitRecursively({
                    pageText,
                    startOffset: piece.startOffset,
                    endOffset: piece.endOffset,
                    levelIndex: levelIndex + 1,
                    depth: depth + 1,
                    pageNumber,
                    tokenCounter,
                    config,
                    parentLevel: currentLevel,
                })
            );
        }

        return results;
    }

    chunk({ pages, tokenCounter, config }) {
        const { chunkSize, overlap, minChunkSize, maxChunkSize } = config;
        const allChunks = [];

        for (const page of pages) {
            if (!page?.text || !page.text.trim()) {
                continue;
            }

            const pageText = page.text;
            const pieces = this.splitRecursively({
                pageText,
                startOffset: 0,
                endOffset: pageText.length,
                levelIndex: 0,
                depth: 0,
                pageNumber: page.pageNumber,
                tokenCounter,
                config,
            });

            if (pieces.length === 0) continue;

            const pageChunks = [];
            let currentPieces = [];

            const finalizeCurrent = () => {
                if (currentPieces.length === 0) return;

                const startOffset = currentPieces[0].startOffset;
                const endOffset = currentPieces[currentPieces.length - 1].endOffset;
                const text = pageText.slice(startOffset, endOffset).trim();
                const tokenCount = tokenCounter.count(text);
                const splitLevel = getDeepestLevel(currentPieces);

                if (text.length > 0) {
                    pageChunks.push({
                        startOffset,
                        endOffset,
                        text,
                        tokenCount,
                        metadata: {
                            startPage: page.pageNumber,
                            endPage: page.pageNumber,
                            strategy: "recursive",
                            splitLevel,
                            sentenceSplit: splitLevel === "token" || splitLevel === "word",
                        },
                    });
                }
            };

            for (const piece of pieces) {
                if (currentPieces.length === 0) {
                    currentPieces.push(piece);
                    continue;
                }

                const candidateText = pageText
                    .slice(currentPieces[0].startOffset, piece.endOffset)
                    .trim();
                const candidateTokens = tokenCounter.count(candidateText);

                if (candidateTokens <= chunkSize) {
                    currentPieces.push(piece);
                } else {
                    finalizeCurrent();
                    currentPieces = getOverlapPieces(
                        currentPieces,
                        overlap,
                        piece.tokenCount,
                        chunkSize
                    );

                    // Verify overlap + new piece also fits under chunkSize
                    while (currentPieces.length > 0) {
                        const withOverlap = pageText
                            .slice(currentPieces[0].startOffset, piece.endOffset)
                            .trim();
                        if (tokenCounter.count(withOverlap) <= chunkSize) break;
                        currentPieces.shift();
                    }

                    currentPieces.push(piece);
                }
            }

            finalizeCurrent();

            // Handle small final chunk without duplicating overlap
            if (pageChunks.length > 1) {
                const lastChunk = pageChunks[pageChunks.length - 1];
                if (lastChunk.tokenCount < minChunkSize) {
                    const prevChunk = pageChunks[pageChunks.length - 2];
                    const mergedText = pageText
                        .slice(prevChunk.startOffset, lastChunk.endOffset)
                        .trim();
                    const mergedTokens = tokenCounter.count(mergedText);

                    if (mergedTokens <= maxChunkSize) {
                        const mergedLevel =
                            (LEVEL_RANK[lastChunk.metadata.splitLevel] ?? 0) >
                                (LEVEL_RANK[prevChunk.metadata.splitLevel] ?? 0)
                                ? lastChunk.metadata.splitLevel
                                : prevChunk.metadata.splitLevel;

                        pageChunks[pageChunks.length - 2] = {
                            startOffset: prevChunk.startOffset,
                            endOffset: lastChunk.endOffset,
                            text: mergedText,
                            tokenCount: mergedTokens,
                            metadata: {
                                ...prevChunk.metadata,
                                splitLevel: mergedLevel,
                                sentenceSplit:
                                    prevChunk.metadata.sentenceSplit ||
                                    lastChunk.metadata.sentenceSplit,
                            },
                        };
                        pageChunks.pop();
                    } else {
                        lastChunk.metadata.warning = {
                            code: "SMALL_FINAL_CHUNK",
                            message: "Final chunk is below the configured minimum size.",
                            tokenCount: lastChunk.tokenCount,
                        };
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