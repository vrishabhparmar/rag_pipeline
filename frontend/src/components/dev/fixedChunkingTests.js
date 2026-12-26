import { ChunkingService } from "../../services/chunking/ChunkingService";
import { validateChunkingConfig } from "../../services/chunking/utils/validateChunkingConfig";
import { TransformersTokenCounter } from "../../services/chunking/tokenizers/TransformersTokenCounter";
import { TransformersEmbeddingProvider } from "../../services/providers/implementations/embeddings/TransformersEmbeddingProvider";
import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../../services/providers/implementations/embeddings/embeddingModelCatelog";

function assert(condition, message) {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
}

function assertThrows(fn, expectedErrorType, message) {
    let threw = false;
    try {
        fn();
    } catch (error) {
        threw = true;
        if (expectedErrorType) {
            assert(
                error instanceof expectedErrorType,
                `${message} (expected ${expectedErrorType.name}, got ${error.constructor.name}: ${error.message})`
            );
        }
    }
    assert(threw, `${message} (did not throw)`);
}

function makeRepeatedWords(count, prefix = "word") {
    return Array.from({ length: count }, (_, i) => `${prefix}${i}`).join(" ");
}

// ---------------------------------------------------------------------------
// 1. Configuration Tests
// ---------------------------------------------------------------------------
function runConfigTests() {
    const valid = validateChunkingConfig();
    assert(valid.chunkSize === 400 && valid.overlap === 50, "Default config mismatch");

    assertThrows(() => validateChunkingConfig({ chunkSize: 0 }), RangeError, "Zero chunkSize");
    assertThrows(() => validateChunkingConfig({ chunkSize: -10 }), RangeError, "Negative chunkSize");
    assertThrows(
        () => validateChunkingConfig({ chunkSize: 100, overlap: 100 }),
        RangeError,
        "Overlap equal to chunkSize"
    );
    assertThrows(
        () => validateChunkingConfig({ chunkSize: 100, overlap: 120 }),
        RangeError,
        "Overlap greater than chunkSize"
    );
    assertThrows(
        () => validateChunkingConfig({ chunkSize: 600, maxChunkSize: 600 }, { modelMaxContentTokens: 510 }),
        RangeError,
        "Chunk size exceeding model limit"
    );
    assertThrows(
        () => validateChunkingConfig({ chunkSize: 40, minChunkSize: 50 }),
        RangeError,
        "Minimum size exceeding chunkSize"
    );
    assertThrows(() => validateChunkingConfig({ chunkSize: 100.5 }), RangeError, "Non-integer chunkSize");
    assertThrows(() => validateChunkingConfig({ overlap: 10.2 }), RangeError, "Non-integer overlap");

    console.log("1. Configuration tests PASS");
}

// ---------------------------------------------------------------------------
// 2. Algorithm & 3. Content Integrity Tests
// ---------------------------------------------------------------------------
async function runAlgorithmAndIntegrityTests(service, tokenCounter) {
    const baseOpts = {
        tokenCounter,
        documentRevisionId: "rev-test-1",
        projectId: "proj-test-1",
    };

    // Empty page
    const emptyRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: "   \n  " }],
    });
    assert(emptyRes.chunks.length === 0 && emptyRes.statistics.totalChunks === 0, "Empty page should yield 0 chunks");

    // Single short page
    const shortText = "Short document with MixedCase and punctuation!";
    const shortRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: shortText }],
        config: { chunkSize: 100, overlap: 10, minChunkSize: 5, maxChunkSize: 120 },
    });
    assert(shortRes.chunks.length === 1, "Short page should produce 1 chunk");
    assert(shortRes.chunks[0].text === shortText, "Original text formatting must be preserved");

    // Exact chunk-size page
    const exactWords = makeRepeatedWords(20, "tok");
    const exactCount = tokenCounter.count(exactWords);
    const exactRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: exactWords }],
        config: { chunkSize: exactCount, overlap: 5, minChunkSize: 5, maxChunkSize: exactCount + 20 },
    });
    assert(exactRes.chunks.length === 1, `Exact chunkSize page should produce 1 chunk, got ${exactRes.chunks.length}`);

    // Slightly larger than chunkSize + multiple chunks + overlapping windows
    const longWords = makeRepeatedWords(90, "alpha");
    const multiRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: longWords }],
        config: { chunkSize: 40, overlap: 10, minChunkSize: 10, maxChunkSize: 60 },
    });
    assert(multiRes.chunks.length >= 2, "Long page should produce multiple chunks");

    // Verify overlap: tail tokens of chunk[i] appear at start of chunk[i+1]
    for (let i = 0; i < multiRes.chunks.length - 1; i++) {
        const currentWords = multiRes.chunks[i].text.split(/\s+/);
        const nextWords = multiRes.chunks[i + 1].text.split(/\s+/);
        const lastWordOfCurrent = currentWords[currentWords.length - 1];
        assert(
            nextWords.includes(lastWordOfCurrent),
            `Expected overlap between chunk ${i} and ${i + 1}`
        );
    }

    // Final chunk below minChunkSize -> merged when <= maxChunkSize
    const mergeWords = makeRepeatedWords(24, "merge");
    const mergeRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: mergeWords }],
        config: { chunkSize: 40, overlap: 5, minChunkSize: 20, maxChunkSize: 80 },
    });
    assert(mergeRes.chunks.length === 1, "Small final chunk should merge when within maxChunkSize");

    // Final chunk below minChunkSize -> retained with warning when merge would exceed maxChunkSize
    const noMergeWords = makeRepeatedWords(35, "nomerge");
    const noMergeRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: noMergeWords }],
        config: { chunkSize: 40, overlap: 0, minChunkSize: 30, maxChunkSize: 45 },
    });
    if (noMergeRes.chunks.length > 1) {
        const last = noMergeRes.chunks[noMergeRes.chunks.length - 1];
        assert(
            last.tokenCount >= 30 || Boolean(last.metadata.warning),
            "Unmergeable small final chunk must be retained with warning"
        );
    }

    // Multiple pages with an empty page in between
    const multiPageRes = await service.chunkDocument({
        ...baseOpts,
        pages: [
            { pageNumber: 1, text: "Page one content. " + makeRepeatedWords(25, "p1") },
            { pageNumber: 2, text: "   " },
            { pageNumber: 3, text: "Page three content. " + makeRepeatedWords(25, "p3") },
        ],
        config: { chunkSize: 40, overlap: 5, minChunkSize: 5, maxChunkSize: 60 },
    });

    // Content integrity assertions across multiPageRes
    multiPageRes.chunks.forEach((chunk, idx) => {
        assert(chunk.position === idx, `Expected sequential position ${idx}, got ${chunk.position}`);
        assert(
            chunk.tokenCount === tokenCounter.count(chunk.text),
            `Token count mismatch on chunk ${idx}`
        );
        assert(
            chunk.metadata.startPage === chunk.metadata.endPage &&
            (chunk.metadata.startPage === 1 || chunk.metadata.startPage === 3),
            `Unexpected page metadata on chunk ${idx}: ${JSON.stringify(chunk.metadata)}`
        );
    });

    // 1. Multiple chunks from one page (> 800 tokens)
    const largePageText = makeRepeatedWords(500, "chunk");
    const totalPageTokens = tokenCounter.count(largePageText);
    assert(totalPageTokens > 800, `Expected > 800 tokens, got ${totalPageTokens}`);

    const largePageRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: largePageText }],
        config: { chunkSize: 400, overlap: 50, minChunkSize: 30, maxChunkSize: 510 },
    });

    assert(
        largePageRes.chunks.length >= 3,
        `Expected at least 3 chunks for ${totalPageTokens} tokens, got ${largePageRes.chunks.length}`
    );
    assert(
        largePageRes.chunks.every((c) => c.metadata.startPage === 1 && c.metadata.endPage === 1),
        "All chunks from a single page should reference page 1"
    );
    console.log("Multiple chunks from one page PASS:", {
        totalPageTokens,
        chunkCount: largePageRes.chunks.length,
    });

    // 2. Overlap correctness (chunkSize: 400, overlap: 50 -> exactly 50 shared tokens)
    const singleTokenVocab = [
        "time", "year", "way", "day", "man", "world", "life", "hand", "part", "child",
        "eye", "woman", "place", "work", "week", "case", "point", "group", "fact", "home",
        "water", "room", "mother", "area", "money", "story", "month", "lot", "right", "study",
        "book", "job", "word", "issue", "side", "kind", "head", "house", "friend", "father",
        "power", "hour", "game", "line", "end", "member", "law", "car", "city", "name",
        "team", "minute", "idea", "kid", "body", "back", "parent", "face", "level", "office",
    ];

    // Build ~900 tokens using distinct 1-token words (cycle length 60 > overlap 50)
    const overlapTestText = Array.from(
        { length: 900 },
        (_, i) => singleTokenVocab[i % singleTokenVocab.length]
    ).join(" ");

    const overlapRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: overlapTestText }],
        config: { chunkSize: 400, overlap: 50, minChunkSize: 30, maxChunkSize: 510 },
    });

    assert(overlapRes.chunks.length >= 2, "Expected at least 2 chunks for overlap verification");

    for (let i = 0; i < overlapRes.chunks.length - 1; i++) {
        const prevTokens = tokenCounter.encode(overlapRes.chunks[i].text);
        const nextTokens = tokenCounter.encode(overlapRes.chunks[i + 1].text);

        const expectedShared = prevTokens.slice(-50);
        const actualShared = nextTokens.slice(0, 50);

        assert(
            expectedShared.length === 50 &&
            expectedShared.every((id, idx) => id === actualShared[idx]),
            `Chunks ${i} and ${i + 1} did not share the exact 50 overlap tokens`
        );

        // Also confirm the 51st token does NOT match (overlap is 50, not 51+)
        const prev51 = prevTokens.slice(-51);
        const next51 = nextTokens.slice(0, 51);
        assert(
            !prev51.every((id, idx) => id === next51[idx]),
            `Chunks ${i} and ${i + 1} shared more than 50 tokens`
        );
    }

    console.log("Overlap correctness (exact 50 tokens) PASS");

    console.log("2-3. Algorithm & Content Integrity tests PASS");
}



// ---------------------------------------------------------------------------
// 4. Model Compatibility Tests
// ---------------------------------------------------------------------------
async function runModelCompatibilityTests(service, tokenCounter, modelId) {
    const provider = new TransformersEmbeddingProvider();

    try {
        const initInfo = await provider.initialize({ modelId });
        const maxContentTokens = initInfo.maxContentTokens ?? 510;

        const pages = [
            {
                pageNumber: 1,
                text: "Retrieval Augmented Generation preserves exact source text. ".repeat(40),
            },
        ];

        const result = await service.chunkDocument({
            pages,
            tokenCounter,
            documentRevisionId: "rev-compat",
            projectId: "proj-compat",
            modelMaxContentTokens: maxContentTokens,
            config: {
                chunkSize: 400,
                overlap: 50,
                minChunkSize: 30,
                maxChunkSize: maxContentTokens,
            },
        });

        assert(
            result.chunks.every((c) => c.tokenCount <= maxContentTokens),
            "Every chunk must stay within model maxContentTokens"
        );

        // Should embed cleanly with allowTruncation: false (no silent truncation)
        const vectors = await provider.embed(
            result.chunks.map((c) => c.text),
            { allowTruncation: false }
        );
        assert(vectors.length === result.chunks.length, "Vector count must match chunk count");

        console.log("4. Model Compatibility tests PASS:", {
            chunks: result.chunks.length,
            maxContentTokens,
        });
    } finally {
        await provider.dispose();
    }
}

// ---------------------------------------------------------------------------
// 5. Performance Tests
// ---------------------------------------------------------------------------
async function runPerformanceTests(service, tokenCounter) {
    const makePages = (pageCount, sentencesPerPage) =>
        Array.from({ length: pageCount }, (_, i) => ({
            pageNumber: i + 1,
            text: `Page ${i + 1}. ${"Retrieval augmented generation combines search and synthesis. ".repeat(sentencesPerPage)}`,
        }));

    const scenarios = [
        { name: "Short (1 page)", pages: makePages(1, 15) },
        { name: "Medium (20 pages)", pages: makePages(20, 30) },
        { name: "Large (50 pages, several thousand tokens)", pages: makePages(50, 40) },
    ];

    const perfResults = [];
    for (const scenario of scenarios) {
        const res = await service.chunkDocument({
            pages: scenario.pages,
            tokenCounter,
            documentRevisionId: `rev-${scenario.name}`,
            projectId: "proj-perf",
        });

        perfResults.push({
            scenario: scenario.name,
            ...res.statistics,
        });
    }

    console.table(perfResults);
    console.log("5. Performance tests PASS");
}

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------
export async function testFixedChunking() {
    const model = EMBEDDING_MODELS.find((m) => m.id === DEFAULT_EMBEDDING_MODEL);
    const tokenCounter = new TransformersTokenCounter({ modelId: model.modelId });
    const service = new ChunkingService();

    try {
        runConfigTests();
        await tokenCounter.initialize();
        await runAlgorithmAndIntegrityTests(service, tokenCounter);
        await runModelCompatibilityTests(service, tokenCounter, model.modelId);
        await runPerformanceTests(service, tokenCounter);

        console.log("ALL FIXED-CHUNKING TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("Fixed-chunking test failed:", error);
        throw error;
    } finally {
        await tokenCounter.dispose();
    }
}