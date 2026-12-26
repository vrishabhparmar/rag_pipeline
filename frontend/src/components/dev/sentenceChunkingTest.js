import { ChunkingService } from "../../services/chunking/ChunkingService";
import { validateChunkingConfig } from "../../services/chunking/utils/validateChunkingConfig";
import { splitIntoSentences } from "../../services/chunking/utils/splitIntoSentences";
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

// ---------------------------------------------------------------------------
// Test 1 — Configuration Tests
// ---------------------------------------------------------------------------
async function runConfigTests(service, tokenCounter) {
    const valid = validateChunkingConfig({ strategy: "sentence", chunkSize: 400, overlap: 50 });
    assert(valid.strategy === "sentence" && valid.chunkSize === 400 && valid.overlap === 50, "Valid sentence config failed");

    assertThrows(() => validateChunkingConfig({ chunkSize: 100, overlap: 100 }), RangeError, "Overlap equal to chunkSize");
    assertThrows(() => validateChunkingConfig({ chunkSize: 100, overlap: 120 }), RangeError, "Overlap greater than chunkSize");
    assertThrows(() => validateChunkingConfig({ overlap: -1 }), RangeError, "Negative overlap");
    assertThrows(
        () => validateChunkingConfig({ chunkSize: 600, maxChunkSize: 600 }, { modelMaxContentTokens: 510 }),
        RangeError,
        "Chunk size exceeding model limit"
    );

    let invalidStrategyThrew = false;
    try {
        await service.chunkDocument({
            pages: [{ pageNumber: 1, text: "Hello world." }],
            tokenCounter,
            documentRevisionId: "rev-invalid",
            projectId: "proj-invalid",
            config: { strategy: "invalid-strategy" },
        });
    } catch {
        invalidStrategyThrew = true;
    }
    assert(invalidStrategyThrew, "Invalid strategy should throw");

    console.log("Test 1 (Configuration) PASS");
}

// ---------------------------------------------------------------------------
// Test 2 — Sentence Detection Tests
// ---------------------------------------------------------------------------
function runSentenceDetectionTests() {
    assert(splitIntoSentences("").length === 0, "Empty string -> 0 sentences");
    assert(splitIntoSentences("   \n\n  ").length === 0, "Whitespace -> 0 sentences");

    const single = splitIntoSentences("Single sentence here.");
    assert(single.length === 1 && single[0].text === "Single sentence here.", "Single sentence mismatch");

    const multi = splitIntoSentences("First sentence. Second sentence! Third sentence?");
    assert(multi.length === 3, `Expected 3 sentences, got ${multi.length}`);

    const newlines = splitIntoSentences("Line one.\n\nLine two.\nLine three.");
    assert(newlines.length === 3, `Expected 3 sentences across newlines, got ${newlines.length}`);

    // Abbreviations & decimals
    const abbrText = "Dr. Smith and Mr. Jones met at 3.14 p.m. to discuss e.g. retrieval.";
    const abbrSentences = splitIntoSentences(abbrText);
    assert(abbrSentences.length >= 1, "Abbreviations/decimals should segment cleanly");
    abbrSentences.forEach((s) => {
        assert(
            abbrText.slice(s.startOffset, s.endOffset) === s.text,
            "Sentence offsets must exactly match source substring"
        );
    });

    // Unicode & no ending punctuation
    const unicodeText = "Café naïve 🚀 résumé. No punctuation at end";
    const unicodeSentences = splitIntoSentences(unicodeText);
    assert(unicodeSentences.length === 2, `Expected 2 unicode sentences, got ${unicodeSentences.length}`);
    assert(
        unicodeText.slice(unicodeSentences[1].startOffset, unicodeSentences[1].endOffset) ===
        unicodeSentences[1].text,
        "Unicode UTF-16 offsets must match"
    );

    console.log("Test 2 (Sentence detection) PASS");
}

// ---------------------------------------------------------------------------
// Test 3 — Chunk Grouping & Test 4 — Overlap
// ---------------------------------------------------------------------------
async function runGroupingAndOverlapTests(service, tokenCounter) {
    const baseOpts = {
        tokenCounter,
        documentRevisionId: "rev-sent-1",
        projectId: "proj-sent-1",
    };

    // Empty page -> 0 chunks
    const emptyRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: "   " }],
        config: { strategy: "sentence" },
    });
    assert(emptyRes.chunks.length === 0, "Empty page should produce 0 chunks");

    // One short sentence -> 1 chunk
    const shortRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: "One short sentence." }],
        config: { strategy: "sentence", chunkSize: 100, overlap: 20, minChunkSize: 3, maxChunkSize: 120 },
    });
    assert(shortRes.chunks.length === 1 && shortRes.chunks[0].metadata.sentenceSplit === false, "Short sentence should produce 1 non-split chunk");

    // Exact target size -> 1 chunk
    const s1 = "Artificial intelligence helps automate workflows cleanly.";
    const s2 = "Vector search retrieves relevant passages quickly.";
    const exactTarget = tokenCounter.count(`${s1} ${s2}`);
    const exactRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: `${s1} ${s2}` }],
        config: { strategy: "sentence", chunkSize: exactTarget, overlap: 5, minChunkSize: 3, maxChunkSize: exactTarget + 20 },
    });
    assert(exactRes.chunks.length === 1, `Exact target should fit in 1 chunk, got ${exactRes.chunks.length}`);

    // Several short sentences -> grouped + sentence-aware overlap
    const sentences = Array.from(
        { length: 12 },
        (_, i) => `Sentence number ${i + 1} explains retrieval augmented generation step ${i + 1}.`
    );
    const groupedText = sentences.join(" ");
    const groupedRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: groupedText }],
        config: { strategy: "sentence", chunkSize: 55, overlap: 20, minChunkSize: 10, maxChunkSize: 80 },
    });
    assert(groupedRes.chunks.length >= 2, "Expected multiple grouped chunks");

    // Verify overlap: Chunk 0 has no prior overlap; Chunk i+1 starts with complete sentence(s) from end of Chunk i
    assert(groupedRes.chunks[0].text.startsWith(sentences[0]), "First chunk should start at sentence 1");
    for (let i = 0; i < groupedRes.chunks.length - 1; i++) {
        const currSentences = splitIntoSentences(groupedRes.chunks[i].text).map((s) => s.text.trim());
        const nextSentences = splitIntoSentences(groupedRes.chunks[i + 1].text).map((s) => s.text.trim());
        const lastCurr = currSentences[currSentences.length - 1];

        assert(
            nextSentences[0] === lastCurr || nextSentences.includes(lastCurr),
            `Expected complete-sentence overlap between chunk ${i} and ${i + 1}`
        );
        assert(groupedRes.chunks[i + 1].tokenCount <= 80, "Overlap must not exceed maxChunkSize");
    }

    // One oversized sentence (> chunkSize) -> fallback split
    const oversizedSentence = "Oversized sentence token ".repeat(30).trim() + ".";
    const oversizedRes = await service.chunkDocument({
        ...baseOpts,
        pages: [{ pageNumber: 1, text: oversizedSentence }],
        config: { strategy: "sentence", chunkSize: 40, overlap: 10, minChunkSize: 5, maxChunkSize: 60 },
    });
    assert(
        oversizedRes.chunks.length >= 2 &&
        oversizedRes.chunks.every((c) => c.metadata.sentenceSplit === true && c.tokenCount <= 60),
        "Oversized sentence must trigger fallback split with sentenceSplit: true"
    );

    console.log("Test 3 (Grouping) & Test 4 (Overlap) PASS");
}

// ---------------------------------------------------------------------------
// Test 5 — Content Integrity (Offset-based reconstruction)
// ---------------------------------------------------------------------------
async function runContentIntegrityTests(service, tokenCounter) {
    const page1 =
        "Dr. Ada Lovelace wrote early algorithms!  \nShe predicted symbolic computing.\nSecond paragraph with 3.14 precision.";
    const page2 = "Page two starts here. Page two ends cleanly.";

    const res = await service.chunkDocument({
        pages: [
            { pageNumber: 1, text: page1 },
            { pageNumber: 2, text: page2 },
        ],
        tokenCounter,
        documentRevisionId: "rev-integrity",
        projectId: "proj-integrity",
        config: { strategy: "sentence", chunkSize: 20, overlap: 8, minChunkSize: 5, maxChunkSize: 40 },
    });

    const pagesByNum = { 1: page1, 2: page2 };

    // Verify sequential positions and exact substring match on source page
    res.chunks.forEach((chunk, idx) => {
        assert(chunk.position === idx, `Position mismatch at ${idx}`);
        assert(chunk.metadata.startPage === chunk.metadata.endPage, "Chunk should not cross pages");
        const sourcePage = pagesByNum[chunk.metadata.startPage];
        assert(sourcePage.includes(chunk.text), `Chunk ${idx} altered original formatting/whitespace`);
    });

    // Reconstruct non-overlapping coverage via offsets per page
    for (const pageNum of [1, 2]) {
        const source = pagesByNum[pageNum];
        const pageChunks = res.chunks.filter((c) => c.metadata.startPage === pageNum);
        let cursor = 0;
        let reconstructed = "";

        for (const chunk of pageChunks) {
            const idx = source.indexOf(chunk.text, Math.max(0, cursor - chunk.text.length));
            assert(idx !== -1, `Could not locate chunk on page ${pageNum}`);
            if (idx + chunk.text.length > cursor) {
                const startSlice = Math.max(idx, cursor);
                reconstructed += source.slice(cursor, startSlice) + source.slice(startSlice, idx + chunk.text.length);
                cursor = idx + chunk.text.length;
            }
        }
        assert(reconstructed.trim() === source.trim(), `Reconstructed page ${pageNum} did not match original`);
    }

    console.log("Test 5 (Content integrity) PASS");
}

// ---------------------------------------------------------------------------
// Test 6 — Model Compatibility
// ---------------------------------------------------------------------------
async function runModelCompatibilityTests(service, tokenCounter, modelId) {
    const provider = new TransformersEmbeddingProvider();

    try {
        const initInfo = await provider.initialize({ modelId });
        const maxContentTokens = initInfo.maxContentTokens ?? 510;

        const text = Array.from(
            { length: 40 },
            (_, i) => `Document sentence ${i + 1} tests model compatibility without truncation.`
        ).join(" ");

        const res = await service.chunkDocument({
            pages: [{ pageNumber: 1, text }],
            tokenCounter,
            documentRevisionId: "rev-compat",
            projectId: "proj-compat",
            modelMaxContentTokens: maxContentTokens,
            config: {
                strategy: "sentence",
                chunkSize: 400,
                overlap: 50,
                minChunkSize: 30,
                maxChunkSize: maxContentTokens,
            },
        });

        for (const chunk of res.chunks) {
            const count = tokenCounter.count(chunk.text);
            assert(count <= maxContentTokens, `Chunk exceeded ${maxContentTokens} tokens (${count})`);
        }

        const vectors = await provider.embed(
            res.chunks.map((c) => c.text),
            { allowTruncation: false }
        );
        assert(vectors.length === res.chunks.length, "Embedding vector count mismatch");

        console.log("Test 6 (Model compatibility) PASS");
    } finally {
        await provider.dispose();
    }
}

// ---------------------------------------------------------------------------
// Test 7 — Performance Comparison (Sentence vs Fixed-Size)
// ---------------------------------------------------------------------------
async function runPerformanceTests(service, tokenCounter) {
    const makePages = (pageCount, sentencesPerPage) =>
        Array.from({ length: pageCount }, (_, p) => ({
            pageNumber: p + 1,
            text: Array.from(
                { length: sentencesPerPage },
                (__, s) => `Page ${p + 1} sentence ${s + 1} explains local RAG chunking strategies.`
            ).join(" "),
        }));

    const scenarios = [
        { name: "Short (1 page)", pages: makePages(1, 15) },
        { name: "Medium (20 pages)", pages: makePages(20, 30) },
        { name: "Large (50 pages)", pages: makePages(50, 40) },
    ];

    const comparison = [];

    for (const scenario of scenarios) {
        for (const strategy of ["fixed-size", "sentence"]) {
            const res = await service.chunkDocument({
                pages: scenario.pages,
                tokenCounter,
                documentRevisionId: `rev-${scenario.name}-${strategy}`,
                projectId: "proj-perf",
                config: { strategy },
            });

            comparison.push({
                scenario: scenario.name,
                strategy,
                ...res.statistics,
            });
        }
    }

    console.table(comparison);
    console.log("Test 7 (Performance comparison) PASS");
}

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------
export async function testSentenceChunking() {
    const model = EMBEDDING_MODELS.find((m) => m.id === DEFAULT_EMBEDDING_MODEL);
    const tokenCounter = new TransformersTokenCounter({ modelId: model.modelId });
    const service = new ChunkingService();

    try {
        await tokenCounter.initialize();
        await runConfigTests(service, tokenCounter);
        runSentenceDetectionTests();
        await runGroupingAndOverlapTests(service, tokenCounter);
        await runContentIntegrityTests(service, tokenCounter);
        await runModelCompatibilityTests(service, tokenCounter, model.modelId);
        await runPerformanceTests(service, tokenCounter);

        console.log("ALL SENTENCE-CHUNKING TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("Sentence-chunking test failed:", error);
        throw error;
    } finally {
        await tokenCounter.dispose();
    }
}