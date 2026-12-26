import { ChunkingService } from "../../services/chunking/ChunkingService";
import { validateChunkingConfig } from "../../services/chunking/utils/validateChunkingConfig";
import { splitIntoParagraphs } from "../../services/chunking/utils/splitIntoParagraphs";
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

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0
        ? sorted[mid]
        : Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
}

// ---------------------------------------------------------------------------
// Test 1 — Configuration Validation
// ---------------------------------------------------------------------------
async function runConfigTests(service, tokenCounter) {
    const valid = validateChunkingConfig({ strategy: "recursive", chunkSize: 400, overlap: 50 });
    assert(valid.strategy === "recursive" && valid.chunkSize === 400 && valid.overlap === 50, "Valid recursive config failed");

    assertThrows(() => validateChunkingConfig({ overlap: -5 }), RangeError, "Negative overlap");
    assertThrows(() => validateChunkingConfig({ chunkSize: 100, overlap: 100 }), RangeError, "Overlap equal to chunkSize");
    assertThrows(() => validateChunkingConfig({ chunkSize: 100, overlap: 120 }), RangeError, "Overlap greater than chunkSize");
    assertThrows(
        () => validateChunkingConfig({ chunkSize: 600, maxChunkSize: 600 }, { modelMaxContentTokens: 510 }),
        RangeError,
        "Chunk size exceeding model limit"
    );
    assertThrows(
        () => validateChunkingConfig({ separators: "not-an-array" }),
        TypeError,
        "Invalid separators (non-array)"
    );
    assertThrows(
        () => validateChunkingConfig({ separators: ["\n\n", 123] }),
        TypeError,
        "Invalid separators (non-string element)"
    );

    let invalidStrategyThrew = false;
    try {
        await service.chunkDocument({
            pages: [{ pageNumber: 1, text: "Sample text." }],
            tokenCounter,
            documentRevisionId: "rev-invalid",
            projectId: "proj-invalid",
            config: { strategy: "unknown-strategy" },
        });
    } catch {
        invalidStrategyThrew = true;
    }
    assert(invalidStrategyThrew, "Invalid strategy should throw");

    console.log("Test 1 (Configuration validation) PASS");
}

// ---------------------------------------------------------------------------
// Test 2 — Paragraph Splitting
// ---------------------------------------------------------------------------
function runParagraphSplittingTests() {
    assert(splitIntoParagraphs("").length === 0, "Empty text -> 0 paragraphs");
    assert(splitIntoParagraphs("  \r\n\t\n  ").length === 0, "Whitespace text -> 0 paragraphs");

    const single = splitIntoParagraphs("Single paragraph with text.");
    assert(single.length === 1 && single[0].text === "Single paragraph with text.", "Single paragraph mismatch");

    const unixText = "First paragraph.\n\nSecond paragraph.\n\n\n\nThird paragraph.";
    const unixParas = splitIntoParagraphs(unixText);
    assert(unixParas.length === 3, `Expected 3 Unix paragraphs, got ${unixParas.length}`);
    unixParas.forEach((p) => {
        assert(unixText.slice(p.startOffset, p.endOffset) === p.text, "Unix paragraph offsets mismatch");
    });

    const winText = "Win one.\r\n\r\nWin two.\r\n  \r\nWin three.";
    const winParas = splitIntoParagraphs(winText);
    assert(winParas.length === 3, `Expected 3 Windows paragraphs, got ${winParas.length}`);
    winParas.forEach((p) => {
        assert(winText.slice(p.startOffset, p.endOffset) === p.text, "Windows paragraph offsets mismatch");
    });

    const unicodeText = "Café naïve 🚀.\n\nRésumé über 🌍.";
    const unicodeParas = splitIntoParagraphs(unicodeText);
    assert(unicodeParas.length === 2, "Unicode paragraph count mismatch");
    unicodeParas.forEach((p) => {
        assert(unicodeText.slice(p.startOffset, p.endOffset) === p.text, "Unicode UTF-16 offsets mismatch");
    });

    console.log("Test 2 (Paragraph splitting) PASS");
}

// ---------------------------------------------------------------------------
// Test 3 — Recursive Splitting & Test 4 — Hierarchy Correctness
// ---------------------------------------------------------------------------
async function runRecursiveAndHierarchyTests(service, tokenCounter) {
    const baseOpts = {
        tokenCounter,
        documentRevisionId: "rev-rec-1",
        projectId: "proj-rec-1",
    };

    // Short section -> 1 chunk
    const shortRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: "Short section.\n\nFits in one chunk." }],
        config: { strategy: "recursive", chunkSize: 100, overlap: 10, minChunkSize: 3, maxChunkSize: 120 },
    });
    assert(shortRes.chunks.length === 1, "Short section should produce 1 chunk");

    // Hierarchy correctness:
    // - Para 1: small (~15 tokens) -> kept intact
    // - Para 2: medium (~25 tokens) -> kept intact
    // - Para 3: large (~70 tokens, multiple sentences) -> split at sentence level
    const smallPara = "Introduction paragraph stays together.";
    const mediumPara = "Second paragraph has enough words to stay intact as one paragraph unit.";
    const largePara = Array.from(
        { length: 6 },
        (_, i) => `Sentence ${i + 1} inside a large paragraph triggers sentence splitting.`
    ).join(" ");

    const hierarchyText = `${smallPara}\n\n${mediumPara}\n\n${largePara}`;
    const hierarchyRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: hierarchyText }],
        config: { strategy: "recursive", chunkSize: 35, overlap: 8, minChunkSize: 5, maxChunkSize: 60 },
    });

    assert(hierarchyRes.chunks.length >= 3, "Hierarchy test should produce multiple chunks");
    assert(hierarchyRes.chunks[0].text.includes(smallPara), "Small paragraph should remain intact in first chunk");
    assert(
        hierarchyRes.chunks.some((c) => c.metadata.splitLevel === "sentence"),
        "Large paragraph should fall back to sentence-level splitting"
    );

    // Very long unbroken text -> token fallback
    const unbroken = "token-segment-without-spaces-".repeat(25); // single unbroken token-heavy string
    const tokenRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: unbroken }],
        config: { strategy: "recursive", chunkSize: 30, overlap: 5, minChunkSize: 5, maxChunkSize: 50 },
    });

    console.log("tokenRes chunks:", tokenRes.chunks);

    assert(
        tokenRes.chunks.length >= 2 &&
        tokenRes.chunks.every((c) => c.metadata.splitLevel === "token" && c.tokenCount <= 50),
        "Unbroken text must trigger token-window fallback without exceeding maxChunkSize"
    );

    // Multiple pages -> page metadata preserved
    const multiPageRes = await service.chunkDocument({
        ...baseOpts,
        pages: [
            { pageNumber: 1, text: "Page one paragraph.\n\nAnother page one paragraph." },
            { pageNumber: 2, text: "Page two paragraph.\n\nAnother page two paragraph." },
        ],
        config: { strategy: "recursive", chunkSize: 100, overlap: 10, minChunkSize: 3, maxChunkSize: 120 },
    });
    assert(
        multiPageRes.chunks.length === 2 &&
        multiPageRes.chunks[0].metadata.startPage === 1 &&
        multiPageRes.chunks[1].metadata.startPage === 2,
        "Page metadata must match source pages"
    );

    console.log("Test 3 (Recursive splitting) & Test 4 (Hierarchy correctness) PASS");
}

// ---------------------------------------------------------------------------
// Test 5 — Overlap & Test 6 — Content Integrity (Offset-based)
// ---------------------------------------------------------------------------
async function runOverlapAndIntegrityTests(service, tokenCounter) {
    const page1 = [
        "Paragraph one introduces retrieval augmented generation cleanly.",
        "Paragraph two explains hierarchical splitting in detail.",
        "Paragraph three preserves punctuation, newlines,\nand exact whitespace!",
        "Paragraph four closes the first page.",
    ].join("\n\n");

    const res = await service.chunkDocument({
        pages: [{ pageNumber: 1, text: page1 }],
        tokenCounter,
        documentRevisionId: "rev-overlap",
        projectId: "proj-overlap",
        config: { strategy: "recursive", chunkSize: 22, overlap: 10, minChunkSize: 5, maxChunkSize: 40 },
    });

    assert(res.chunks.length >= 2, "Expected multiple chunks for overlap/integrity test");
    assert(res.chunks[0].text.startsWith("Paragraph one"), "First chunk must not have prior overlap");

    // Reconstruct source text sequentially via offsets
    let cursor = 0;
    let reconstructed = "";

    res.chunks.forEach((chunk, idx) => {
        assert(chunk.position === idx, `Expected sequential position ${idx}, got ${chunk.position}`);
        assert(chunk.tokenCount <= 40, `Chunk ${idx} exceeded maxChunkSize`);

        const idxInSource = page1.indexOf(chunk.text, Math.max(0, cursor - chunk.text.length));
        assert(idxInSource !== -1, `Chunk ${idx} altered original source text`);

        if (idxInSource + chunk.text.length > cursor) {
            const startSlice = Math.max(idxInSource, cursor);
            reconstructed +=
                page1.slice(cursor, startSlice) +
                page1.slice(startSlice, idxInSource + chunk.text.length);
            cursor = idxInSource + chunk.text.length;
        }
    });

    assert(reconstructed.trim() === page1.trim(), "Reconstructed text did not match original page");
    console.log("Test 5 (Overlap) & Test 6 (Content integrity) PASS");
}

// ---------------------------------------------------------------------------
// Test 7 — Model Compatibility
// ---------------------------------------------------------------------------
async function runModelCompatibilityTests(service, tokenCounter, modelId) {
    const provider = new TransformersEmbeddingProvider();

    try {
        const initInfo = await provider.initialize({ modelId });
        const maxContentTokens = initInfo.maxContentTokens ?? 510;

        const text = Array.from(
            { length: 20 },
            (_, p) =>
                `Paragraph ${p + 1}. ` +
                "Recursive chunking preserves structure without exceeding token limits. ".repeat(4)
        ).join("\n\n");

        const res = await service.chunkDocument({
            pages: [{ pageNumber: 1, text }],
            tokenCounter,
            documentRevisionId: "rev-compat",
            projectId: "proj-compat",
            modelMaxContentTokens: maxContentTokens,
            config: {
                strategy: "recursive",
                chunkSize: 400,
                overlap: 50,
                minChunkSize: 30,
                maxChunkSize: maxContentTokens,
            },
        });

        for (const chunk of res.chunks) {
            const actualCount = tokenCounter.count(chunk.text);
            assert(actualCount <= 510 && actualCount <= maxContentTokens, `Chunk exceeded limit: ${actualCount}`);
            assert(actualCount === chunk.tokenCount, `Token count mismatch: ${actualCount} vs ${chunk.tokenCount}`);
        }

        const vectors = await provider.embed(
            res.chunks.map((c) => c.text),
            { allowTruncation: false }
        );
        assert(vectors.length === res.chunks.length, "Embedding vector count mismatch");

        console.log("Test 7 (Model compatibility) PASS");
    } finally {
        await provider.dispose();
    }
}

// ---------------------------------------------------------------------------
// Test 8 — Performance Comparison (Fixed-size vs Sentence vs Recursive)
// ---------------------------------------------------------------------------
async function runPerformanceTests(service, tokenCounter) {
    const makePages = (pageCount, parasPerPage) =>
        Array.from({ length: pageCount }, (_, p) => ({
            pageNumber: p + 1,
            text: Array.from(
                { length: parasPerPage },
                (__, para) =>
                    `Page ${p + 1} paragraph ${para + 1}. ` +
                    "Retrieval augmented generation compares chunking strategies. ".repeat(4)
            ).join("\n\n"),
        }));

    const scenarios = [
        { name: "Short (1 page)", pages: makePages(1, 5) },
        { name: "Medium (20 pages)", pages: makePages(20, 6) },
        { name: "Large (50 pages)", pages: makePages(50, 8) },
    ];

    const iterations = 5;
    const comparison = [];

    for (const scenario of scenarios) {
        for (const strategy of ["fixed-size", "sentence", "recursive"]) {
            // Warm-up run (not timed)
            await service.chunkDocument({
                pages: scenario.pages.slice(0, 1),
                tokenCounter,
                documentRevisionId: `warmup-${strategy}`,
                projectId: "proj-perf",
                config: { strategy },
            });

            const durations = [];
            let lastResult = null;

            for (let i = 0; i < iterations; i++) {
                lastResult = await service.chunkDocument({
                    pages: scenario.pages,
                    tokenCounter,
                    documentRevisionId: `rev-${scenario.name}-${strategy}`,
                    projectId: "proj-perf",
                    config: { strategy },
                });
                durations.push(lastResult.statistics.processingDurationMs);
            }

            comparison.push({
                scenario: scenario.name,
                strategy,
                medianDurationMs: median(durations),
                minDurationMs: Math.min(...durations),
                maxDurationMs: Math.max(...durations),
                totalChunks: lastResult.statistics.totalChunks,
                totalTokens: lastResult.statistics.totalTokens,
                avgTokens: lastResult.statistics.averageTokensPerChunk,
            });
        }
    }

    console.table(comparison);
    console.log("Test 8 (Warmed-up performance comparison) PASS");
}

function buildMixedStructureFixture() {
    const shortSection = [
        "1. Executive Summary",
        "Local RAG pipelines process documents directly inside the browser without external servers.",
        "This keeps private files on the user's device.",
    ].join("\n\n");

    const multiParaSection = [
        "2. Architecture Overview",
        "Short sentence. " +
        "A medium-length sentence explains how PDF pages are extracted, normalized, and stored in IndexedDB for fast local retrieval. " +
        "Another brief sentence follows.",
        "Paragraph two discusses embeddings. " +
        "Each chunk is converted into a 384-dimensional vector using all-MiniLM-L6-v2. " +
        "Cosine similarity ranks the most relevant chunks for the user query.",
    ].join("\n\n");

    // Oversized paragraph (> 400 tokens) composed of normal sentences
    const oversizedParagraph = [
        "3. Detailed Operational Guidelines",
        Array.from(
            { length: 28 },
            (_, i) =>
                `Guideline ${i + 1} states that every ingested document revision must preserve exact source offsets, page citations, and deterministic token counts.`
        ).join(" "),
    ].join("\n\n");

    // Oversized single sentence (> 400 tokens) with no sentence-ending punctuation until the end
    const oversizedSentenceSection = [
        "4. Long Enumerated Clause",
        "The system must validate " +
        Array.from(
            { length: 65 },
            (_, i) => `clause_item_${i + 1} with explicit boundary checks`
        ).join(", ") +
        ".",
    ].join("\n\n");

    return [
        { pageNumber: 1, text: `${shortSection}\n\n${multiParaSection}` },
        { pageNumber: 2, text: `${oversizedParagraph}\n\n${oversizedSentenceSection}` },
    ];
}

async function runMixedFixtureComparison(service, tokenCounter) {
    const pages = buildMixedStructureFixture();
    const strategies = ["fixed-size", "sentence", "recursive"];
    const summary = [];

    for (const strategy of strategies) {
        const res = await service.chunkDocument({
            pages,
            tokenCounter,
            documentRevisionId: `rev-mixed-${strategy}`,
            projectId: "proj-mixed",
            config: {
                strategy,
                chunkSize: 400,
                overlap: 50,
                minChunkSize: 30,
                maxChunkSize: 510,
            },
        });

        // Verify all chunks stay within maxChunkSize
        for (const chunk of res.chunks) {
            assert(
                chunk.tokenCount <= 510,
                `${strategy} chunk ${chunk.position} exceeded 510 tokens (${chunk.tokenCount})`
            );
        }

        summary.push({
            strategy,
            totalChunks: res.statistics.totalChunks,
            totalTokens: res.statistics.totalTokens,
            avgTokens: res.statistics.averageTokensPerChunk,
            minTokens: res.statistics.minTokensPerChunk,
            maxTokens: res.statistics.maxTokensPerChunk,
        });

        console.log(`\n--- ${strategy.toUpperCase()} chunk boundaries ---`);
        console.table(
            res.chunks.map((c) => ({
                pos: c.position,
                page: c.metadata.startPage,
                tokens: c.tokenCount,
                splitLevel: c.metadata.splitLevel ?? (c.metadata.sentenceSplit ? "fallback" : "n/a"),
                startsWith: c.text.slice(0, 45).replace(/\n/g, "↵"),
                endsWith: c.text.slice(-45).replace(/\n/g, "↵"),
            }))
        );
    }

    console.table(summary);
    console.log("Mixed-structure boundary comparison PASS");
}

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------
export async function testRecursiveChunking() {
    const model = EMBEDDING_MODELS.find((m) => m.id === DEFAULT_EMBEDDING_MODEL);
    const tokenCounter = new TransformersTokenCounter({ modelId: model.modelId });
    const service = new ChunkingService();

    try {
        await tokenCounter.initialize();
        await runConfigTests(service, tokenCounter);
        runParagraphSplittingTests();
        await runRecursiveAndHierarchyTests(service, tokenCounter);
        await runOverlapAndIntegrityTests(service, tokenCounter);
        await runModelCompatibilityTests(service, tokenCounter, model.modelId);
        await runPerformanceTests(service, tokenCounter);
        await runMixedFixtureComparison(service, tokenCounter);

        console.log("ALL RECURSIVE-CHUNKING TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("Recursive-chunking test failed:", error);
        throw error;
    } finally {
        await tokenCounter.dispose();
    }
}