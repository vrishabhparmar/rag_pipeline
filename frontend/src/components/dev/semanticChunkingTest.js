import { ChunkingService } from "../../services/chunking/ChunkingService";
import { SemanticChunker } from "../../services/chunking/strategies/SemanticChunker";
import { validateChunkingConfig } from "../../services/chunking/utils/validateChunkingConfig";
import { cosineSimilarity } from "../../services/chunking/utils/cosineSimilarity";
import { TransformersTokenCounter } from "../../services/chunking/tokenizers/TransformersTokenCounter";
import { TransformersEmbeddingProvider } from "../../services/providers/implementations/embeddings/TransformersEmbeddingProvider";
import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../../services/providers/implementations/embeddings/embeddingModelCatelog";
import { splitIntoSentences } from "../../services/chunking/utils/splitIntoSentences";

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

async function assertRejects(promiseFn, message) {
    let rejected = false;
    try {
        await promiseFn();
    } catch {
        rejected = true;
    }
    assert(rejected, `${message} (did not reject)`);
}

function makeMockVec(first, second = 0) {
    const vec = new Array(384).fill(0);
    vec[0] = first;
    vec[1] = second;
    return vec;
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
function runConfigTests() {
    const valid = validateChunkingConfig({
        strategy: "semantic",
        chunkSize: 400,
        overlap: 50,
        minChunkSize: 30,
        maxChunkSize: 510,
        similarityThreshold: 0.55,
        embeddingBatchSize: 16,
    });
    assert(valid.strategy === "semantic" && valid.similarityThreshold === 0.55, "Valid semantic config failed");

    assertThrows(() => validateChunkingConfig({ overlap: -1 }), RangeError, "Negative overlap");
    assertThrows(() => validateChunkingConfig({ chunkSize: 100, overlap: 100 }), RangeError, "Overlap == chunkSize");
    assertThrows(() => validateChunkingConfig({ chunkSize: 100, overlap: 120 }), RangeError, "Overlap > chunkSize");
    assertThrows(() => validateChunkingConfig({ similarityThreshold: -1.1 }), RangeError, "similarityThreshold < -1");
    assertThrows(() => validateChunkingConfig({ similarityThreshold: 1.1 }), RangeError, "similarityThreshold > 1");
    assertThrows(() => validateChunkingConfig({ chunkSize: 520, maxChunkSize: 510 }), RangeError, "chunkSize > maxChunkSize");
    assertThrows(() => validateChunkingConfig({ embeddingBatchSize: 0 }), RangeError, "embeddingBatchSize <= 0");
    assertThrows(() => validateChunkingConfig({ embeddingBatchSize: 2.5 }), RangeError, "Non-integer embeddingBatchSize");

    console.log("Test 1 (Configuration validation) PASS");
}

// ---------------------------------------------------------------------------
// Test 2 — Sentence Embedding Generation (Order, Batching, Error Handling)
// ---------------------------------------------------------------------------
async function runSentenceEmbeddingTests(tokenCounter) {
    // 3 sentences -> 3 embeddings, 384 dims, order preserved
    const threeSentences = ["First sentence.", "Second sentence.", "Third sentence."];
    const chunker3 = new SemanticChunker({
        embedTexts: async (texts) => texts.map((_, idx) => makeMockVec(idx + 1, 1)),
    });
    const units3 = chunker3.createSentenceUnits(
        threeSentences.join(" "),
        1,
        tokenCounter,
        { maxChunkSize: 510, chunkSize: 400 }
    );
    const embs3 = await chunker3.generateEmbeddings(units3, { embeddingBatchSize: 16 });
    assert(embs3.length === 3 && embs3.every((v) => v.length === 384), "Expected 3x384 embeddings");
    assert(embs3[0][0] === 1 && embs3[1][0] === 2 && embs3[2][0] === 3, "Embedding order mismatch");

    // Multiple batches (20 sentences with batchSize=16 -> 16 + 4)
    const twentyText = Array.from({ length: 20 }, (_, i) => `Sentence ${i + 1}.`).join(" ");
    const batchSizesSeen = [];
    const chunkerBatch = new SemanticChunker({
        embedTexts: async (texts) => {
            batchSizesSeen.push(texts.length);
            return texts.map((t) => makeMockVec(Number(t.match(/\d+/)[0]), 1));
        },
    });
    const units20 = chunkerBatch.createSentenceUnits(twentyText, 1, tokenCounter, {
        maxChunkSize: 510,
        chunkSize: 400,
    });
    const embs20 = await chunkerBatch.generateEmbeddings(units20, { embeddingBatchSize: 16 });
    assert(
        batchSizesSeen.length === 2 && batchSizesSeen[0] === 16 && batchSizesSeen[1] === 4,
        `Unexpected batch sizes: ${batchSizesSeen.join(", ")}`
    );
    assert(embs20.length === 20 && embs20[19][0] === 20, "Multi-batch order mismatch");

    // Propagate worker errors & reject invalid count/dimensions
    const failingChunker = new SemanticChunker({
        embedTexts: async () => {
            throw new Error("Worker crashed");
        },
    });
    await assertRejects(
        () => failingChunker.generateEmbeddings(units3, { embeddingBatchSize: 16 }),
        "Worker error should propagate"
    );

    const wrongCountChunker = new SemanticChunker({
        embedTexts: async () => [makeMockVec(1, 0)],
    });
    await assertRejects(
        () => wrongCountChunker.generateEmbeddings(units3, { embeddingBatchSize: 16 }),
        "Mismatched embedding count should reject"
    );

    const wrongDimChunker = new SemanticChunker({
        embedTexts: async (texts) => texts.map(() => [1, 0, 0]),
    });
    await assertRejects(
        () => wrongDimChunker.generateEmbeddings(units3, { embeddingBatchSize: 16 }),
        "Invalid embedding dimensions should reject"
    );

    console.log("Test 2 (Sentence embedding generation) PASS");
}

// ---------------------------------------------------------------------------
// Test 3 — Cosine Similarity
// ---------------------------------------------------------------------------
function runCosineSimilarityTests() {
    assert(cosineSimilarity([1, 0, 0], [1, 0, 0]) === 1, "Identical vectors -> 1");
    assert(cosineSimilarity([1, 0, 0], [0, 1, 0]) === 0, "Orthogonal vectors -> 0");
    assert(cosineSimilarity([1, 0, 0], [-1, 0, 0]) === -1, "Opposite vectors -> -1");

    assertThrows(() => cosineSimilarity([1, 0], [1, 0, 0]), Error, "Mismatched dimensions should throw");
    assertThrows(() => cosineSimilarity([0, 0, 0], [1, 0, 0]), Error, "Zero-magnitude vector should throw");

    console.log("Test 3 (Cosine similarity) PASS");
}

// ---------------------------------------------------------------------------
// Test 4 — Semantic Boundary Detection (Mocked Embeddings)
// ---------------------------------------------------------------------------
async function runSemanticBoundaryTests(tokenCounter) {
    const sentences = [
        "Topic one sentence alpha.",
        "Topic one sentence beta.",
        "Topic one sentence gamma.",
        "Topic two sentence delta.",
        "Topic two sentence epsilon.",
    ];
    const pageText = sentences.join(" ");

    // S1~S2 high, S2~S3 high, S3~S4 low (orthogonal), S4~S5 high
    const vectorMap = {
        [sentences[0]]: makeMockVec(1, 0),
        [sentences[1]]: makeMockVec(0.98, 0.2),
        [sentences[2]]: makeMockVec(0.95, 0.31),
        [sentences[3]]: makeMockVec(-0.2, 0.98),
        [sentences[4]]: makeMockVec(-0.15, 0.99),
    };

    const chunker = new SemanticChunker({
        embedTexts: async (texts) => texts.map((t) => vectorMap[t]),
    });

    const chunks = await chunker.chunk({
        pages: [{ pageNumber: 1, text: pageText }],
        tokenCounter,
        config: {
            strategy: "semantic",
            chunkSize: 400,
            minChunkSize: 3,
            maxChunkSize: 510,
            overlap: 0,
            similarityThreshold: 0.55,
            embeddingBatchSize: 16,
        },
    });

    assert(chunks.length === 2, `Expected 2 semantic groups, got ${chunks.length}`);
    assert(
        chunks[0].text === `${sentences[0]} ${sentences[1]} ${sentences[2]}`,
        "First group should contain sentences 1-3"
    );
    assert(
        chunks[1].text === `${sentences[3]} ${sentences[4]}`,
        "Second group should contain sentences 4-5"
    );

    // Lower threshold (-0.5) should NOT split at S3->S4
    const mergedChunks = await chunker.chunk({
        pages: [{ pageNumber: 1, text: pageText }],
        tokenCounter,
        config: {
            strategy: "semantic",
            chunkSize: 400,
            minChunkSize: 3,
            maxChunkSize: 510,
            overlap: 0,
            similarityThreshold: -0.5,
            embeddingBatchSize: 16,
        },
    });
    assert(mergedChunks.length === 1, "Lower threshold should merge into 1 chunk");

    console.log("Test 4 (Semantic boundary detection) PASS");
}

// ---------------------------------------------------------------------------
// Test 5 — Token Limits & Test 6 — Overlap & Test 7 — Content Integrity
// ---------------------------------------------------------------------------
async function runLimitsOverlapAndIntegrityTests(tokenCounter) {
    // 5a. Oversized sentence (> maxChunkSize=40) must be split BEFORE embedTexts is called
    const oversizedSentence =
        "Oversized sentence segment ".repeat(25).trim() + ".";
    const embeddedLengths = [];

    const chunker = new SemanticChunker({
        embedTexts: async (texts) => {
            for (const t of texts) {
                embeddedLengths.push(tokenCounter.count(t));
            }
            return texts.map(() => makeMockVec(1, 0));
        },
    });

    const splitChunks = await chunker.chunk({
        pages: [{ pageNumber: 1, text: oversizedSentence }],
        tokenCounter,
        config: {
            strategy: "semantic",
            chunkSize: 30,
            minChunkSize: 5,
            maxChunkSize: 40,
            overlap: 8,
            similarityThreshold: 0.55,
            embeddingBatchSize: 16,
        },
    });

    assert(
        embeddedLengths.every((len) => len <= 40),
        "Oversized sentence must be split before embedding"
    );
    assert(
        splitChunks.length >= 2 &&
        splitChunks.every((c) => c.tokenCount <= 40 && c.metadata.sentenceSplit === true),
        "Split chunks must stay <= maxChunkSize and mark sentenceSplit: true"
    );

    // 6 & 7. Overlap trimming + exact source slice integrity across multiple pages
    const page1 = [
        "First sentence of page one.",
        "Second sentence of page one.",
        "Third sentence of page one.",
        "Fourth sentence of page one.",
    ].join(" ");
    const page2 = "Page two first sentence. Page two second sentence.";

    const service = new ChunkingService();
    const res = await service.chunkDocument({
        pages: [
            { pageNumber: 1, text: page1 },
            { pageNumber: 2, text: page2 },
        ],
        tokenCounter,
        documentRevisionId: "rev-sem-integrity",
        projectId: "proj-sem-integrity",
        embedTexts: async (texts) =>
            texts.map((_, i) => makeMockVec(i % 2 === 0 ? 1 : 0, i % 2 === 0 ? 0 : 1)),
        config: {
            strategy: "semantic",
            chunkSize: 18,
            minChunkSize: 3,
            maxChunkSize: 24,
            overlap: 8,
            similarityThreshold: 0.55,
            embeddingBatchSize: 16,
        },
    });

    const pagesByNum = { 1: page1, 2: page2 };
    res.chunks.forEach((chunk, idx) => {
        assert(chunk.position === idx, `Sequential position mismatch at ${idx}`);
        assert(chunk.tokenCount <= 24, `Chunk ${idx} exceeded maxChunkSize`);
        assert(
            pagesByNum[chunk.metadata.startPage].includes(chunk.text),
            `Chunk ${idx} is not an exact slice of its source page`
        );
    });

    console.log("Test 5 (Token limits), Test 6 (Overlap), & Test 7 (Content integrity) PASS");
}

// ---------------------------------------------------------------------------
// Test 8 — Model Compatibility & Threshold Calibration (Section 12)
// ---------------------------------------------------------------------------
async function runModelCompatibilityAndCalibration(service, tokenCounter, provider) {
    const maxContentTokens = provider.capabilities?.maxContentTokens ?? 510;
    const embedTexts = (texts, batchSize) =>
        provider.embed(texts, { batchSize, allowTruncation: false });

    const multiTopicDoc = [
        {
            pageNumber: 1,
            text: [
                "Solar panels convert sunlight into electricity using photovoltaic cells.",
                "Inverter efficiency determines how much DC power becomes usable AC power.",
                "Battery storage systems help balance renewable energy supply at night.",
                "Sourdough fermentation relies on wild yeast and lactic acid bacteria.",
                "Hydration levels strongly influence the open crumb structure of artisan bread.",
                "Baking in a preheated Dutch oven traps steam for a crisp crust.",
                "Vector databases index high-dimensional embeddings for fast nearest-neighbor search.",
                "Cosine similarity measures the angle between two normalized embedding vectors.",
            ].join(" "),
        },
    ];

    const thresholds = [0.45, 0.55, 0.65, 0.75];
    const calibrationResults = [];

    for (const similarityThreshold of thresholds) {
        const res = await service.chunkDocument({
            pages: multiTopicDoc,
            tokenCounter,
            embedTexts,
            documentRevisionId: `rev-cal-${similarityThreshold}`,
            projectId: "proj-cal",
            modelMaxContentTokens: maxContentTokens,
            config: {
                strategy: "semantic",
                chunkSize: 400,
                minChunkSize: 15,
                maxChunkSize: maxContentTokens,
                overlap: 20,
                similarityThreshold,
                embeddingBatchSize: 16,
            },
        });

        for (const chunk of res.chunks) {
            const actual = tokenCounter.count(chunk.text);
            assert(actual <= maxContentTokens, `Chunk exceeded ${maxContentTokens} (${actual})`);
            assert(actual === chunk.tokenCount, `Token count mismatch (${actual} vs ${chunk.tokenCount})`);
        }

        calibrationResults.push({
            similarityThreshold,
            totalChunks: res.statistics.totalChunks,
            avgTokens: res.statistics.averageTokensPerChunk,
            durationMs: res.statistics.processingDurationMs,
        });
    }

    console.table(calibrationResults);
    console.log("Test 8 (Model compatibility) & Threshold calibration PASS");
}

// ---------------------------------------------------------------------------
// Test 9 — Performance Comparison (All 4 Strategies)
// ---------------------------------------------------------------------------
async function runPerformanceTests(service, tokenCounter, provider, modelInitializationMs) {
    const embedTexts = (texts, batchSize) =>
        provider.embed(texts, { batchSize, allowTruncation: false });

    const makePages = (pageCount, parasPerPage) =>
        Array.from({ length: pageCount }, (_, p) => ({
            pageNumber: p + 1,
            text: Array.from(
                { length: parasPerPage },
                (__, para) =>
                    `Page ${p + 1} paragraph ${para + 1}. ` +
                    "Solar energy powers homes efficiently. Sourdough bread requires patience. Local RAG keeps data private."
            ).join("\n\n"),
        }));

    const scenarios = [
        { name: "Short (1 page)", pages: makePages(1, 4) },
        { name: "Medium (20 pages)", pages: makePages(20, 4) },
        { name: "Large (50 pages)", pages: makePages(50, 4) },
    ];

    const benchmarkConfig = {
        chunkSize: 400,
        minChunkSize: 30,
        maxChunkSize: 510,
        overlap: 50,
    };

    const strategies = ["fixed-size", "sentence", "recursive", "semantic"];
    const iterations = 5;
    const comparison = [];

    for (const scenario of scenarios) {
        const sentenceCount = scenario.pages.reduce(
            (sum, p) => sum + splitIntoSentences(p.text).filter((s) => s.text.trim()).length,
            0
        );

        for (const strategy of strategies) {
            const config =
                strategy === "semantic"
                    ? {
                        ...benchmarkConfig,
                        strategy,
                        similarityThreshold: 0.55,
                        embeddingBatchSize: 16,
                    }
                    : { ...benchmarkConfig, strategy };

            // Warm-up (unmeasured)
            await service.chunkDocument({
                pages: scenario.pages.slice(0, 1),
                tokenCounter,
                embedTexts,
                documentRevisionId: `warmup-${strategy}`,
                projectId: "proj-perf",
                config,
            });

            const durations = [];
            let lastRes = null;

            for (let i = 0; i < iterations; i++) {
                lastRes = await service.chunkDocument({
                    pages: scenario.pages,
                    tokenCounter,
                    embedTexts,
                    documentRevisionId: `rev-${scenario.name}-${strategy}`,
                    projectId: "proj-perf",
                    config,
                });
                durations.push(lastRes.statistics.processingDurationMs);
            }

            comparison.push({
                scenario: scenario.name,
                strategy,
                modelInitializationMs: strategy === "semantic" ? modelInitializationMs : 0,
                medianDurationMs: median(durations),
                sentenceCount,
                embeddingCount: strategy === "semantic" ? sentenceCount : 0,
                totalChunks: lastRes.statistics.totalChunks,
                totalTokens: lastRes.statistics.totalTokens,
                avgTokens: lastRes.statistics.averageTokensPerChunk,
                minTokens: lastRes.statistics.minTokensPerChunk,
                maxTokens: lastRes.statistics.maxTokensPerChunk,
            });
        }
    }

    console.table(comparison);
    assert(comparison.length === 12, `Expected 12 benchmark rows, got ${comparison.length}`);
    console.log("Task 2 (12-row performance benchmark) PASS");
}

export const semanticThresholdFixture = {
    pageNumber: 1,
    text: `
        Insurance eligibility determines who can purchase a policy.
        Applicants must satisfy the insurer's eligibility requirements.
        The applicant's age and residency may affect eligibility.
        The insurer evaluates the applicant before approving coverage.

        Claim settlement begins when a policyholder submits a claim.
        The insurer reviews the submitted claim documents.
        The claim team verifies the policy coverage and supporting evidence.
        The insurer communicates the final claim settlement decision.

        Premium calculations determine the cost of an insurance policy.
        Insurers consider several factors when calculating premiums.
        The policy coverage and risk profile influence premium amounts.
        Policyholders pay premiums according to their selected payment schedule.
    `,
};

async function runThresholdSensitivityTest(service, tokenCounter, provider) {
    const sentences = splitIntoSentences(semanticThresholdFixture.text).filter(
        (s) => s.text.trim().length > 0
    );
    assert(sentences.length === 12, `Expected 12 sentences in fixture, got ${sentences.length}`);

    // Deterministic 384-d unit vectors matching Section 4's exact 2D projections
    const mockEmbeddings = [
        makeMockVec(1, 0),                                   // 1
        makeMockVec(0.95, Math.sqrt(1 - 0.95 ** 2)),         // 2
        makeMockVec(1, 0),                                   // 3
        makeMockVec(1, 0),                                   // 4
        makeMockVec(0, 1),                                   // 5
        makeMockVec(Math.sqrt(1 - 0.2 ** 2), 0.2),           // 6
        makeMockVec(0, 1),                                   // 7
        makeMockVec(Math.sqrt(1 - 0.9 ** 2), 0.9),           // 8
        makeMockVec(-1, 0),                                  // 9
        makeMockVec(-0.95, Math.sqrt(1 - 0.95 ** 2)),        // 10
        makeMockVec(-1, 0),                                  // 11
        makeMockVec(-0.9, Math.sqrt(1 - 0.9 ** 2)),          // 12
    ];

    // Verify expected adjacent similarities
    const expectedSims = [
        0.95, 0.95, 1.0, 0.0, 0.2, 0.2, 0.9, -Math.sqrt(1 - 0.9 ** 2), 0.95, 0.95, 0.9,
    ]; for (let i = 0; i < expectedSims.length; i++) {
        const sim = cosineSimilarity(mockEmbeddings[i], mockEmbeddings[i + 1]);
        assert(
            Math.abs(sim - expectedSims[i]) < 1e-6,
            `Similarity ${i + 1}->${i + 2}: expected ${expectedSims[i]}, got ${sim}`
        );
    }

    const embedMock = async (texts) =>
        texts.map((t) => {
            const idx = sentences.findIndex((s) => s.text.trim() === t.trim());
            assert(idx !== -1, `Unexpected sentence passed to embedTexts: "${t}"`);
            return mockEmbeddings[idx];
        });

    const thresholds = [0.1, 0.3, 0.5, 0.85];
    const thresholdResults = [];

    for (const similarityThreshold of thresholds) {
        const res = await service.chunkDocument({
            pages: [semanticThresholdFixture],
            tokenCounter,
            embedTexts: embedMock,
            documentRevisionId: `rev-thresh-${similarityThreshold}`,
            projectId: "proj-thresh",
            config: {
                strategy: "semantic",
                chunkSize: 400,
                minChunkSize: 10,
                maxChunkSize: 510,
                overlap: 0,
                similarityThreshold,
                embeddingBatchSize: 16,
            },
        });

        for (const chunk of res.chunks) {
            assert(chunk.tokenCount <= 510, `Chunk exceeded 510 tokens (${chunk.tokenCount})`);
            assert(
                semanticThresholdFixture.text.includes(chunk.text),
                "Chunk text must be an exact slice of fixture text"
            );
        }

        thresholdResults.push({
            similarityThreshold,
            totalChunks: res.chunks.length,
            chunks: res.chunks,
        });
    }

    // Monotonicity & sensitivity assertions
    for (let i = 0; i < thresholdResults.length - 1; i++) {
        assert(
            thresholdResults[i].totalChunks <= thresholdResults[i + 1].totalChunks,
            "Higher threshold should produce >= chunks than lower threshold"
        );
    }
    assert(
        thresholdResults[thresholdResults.length - 1].totalChunks >
        thresholdResults[0].totalChunks,
        "Increasing threshold from 0.10 to 0.85 must create additional boundaries"
    );

    // Determinism check (repeat 0.50)
    const repeatRes = await service.chunkDocument({
        pages: [semanticThresholdFixture],
        tokenCounter,
        embedTexts: embedMock,
        documentRevisionId: "rev-thresh-repeat",
        projectId: "proj-thresh",
        config: {
            strategy: "semantic",
            chunkSize: 400,
            minChunkSize: 10,
            maxChunkSize: 510,
            overlap: 0,
            similarityThreshold: 0.5,
            embeddingBatchSize: 16,
        },
    });
    assert(
        JSON.stringify(repeatRes.chunks.map((c) => c.text)) ===
        JSON.stringify(thresholdResults[2].chunks.map((c) => c.text)),
        "Repeated runs with mocked embeddings must be deterministic"
    );

    console.table(
        thresholdResults.map((r) => ({
            similarityThreshold: r.similarityThreshold,
            totalChunks: r.totalChunks,
        }))
    );

    // Real MiniLM experiment on the same 3-topic fixture
    const realVectors = await provider.embed(
        sentences.map((s) => s.text.trim()),
        { batchSize: 16, allowTruncation: false }
    );
    const adjacentSimilarities = [];
    for (let i = 0; i < realVectors.length - 1; i++) {
        adjacentSimilarities.push(
            Number(cosineSimilarity(realVectors[i], realVectors[i + 1]).toFixed(4))
        );
    }

    const start = performance.now();
    const realRes = await service.chunkDocument({
        pages: [semanticThresholdFixture],
        tokenCounter,
        embedTexts: (texts, batchSize) =>
            provider.embed(texts, { batchSize, allowTruncation: false }),
        documentRevisionId: "rev-thresh-real",
        projectId: "proj-thresh",
        config: {
            strategy: "semantic",
            chunkSize: 400,
            minChunkSize: 10,
            maxChunkSize: 510,
            overlap: 0,
            similarityThreshold: 0.55,
            embeddingBatchSize: 16,
        },
    });
    const durationMs = Number((performance.now() - start).toFixed(2));

    console.log("Real MiniLM threshold experiment:", {
        threshold: 0.55,
        adjacentSimilarities,
        totalChunks: realRes.chunks.length,
        chunkBoundaries: realRes.chunks.map((c) => ({
            tokens: c.tokenCount,
            similarityBeforeBoundary: c.metadata.similarityBeforeBoundary,
            preview: c.text.slice(0, 50) + "...",
        })),
        durationMs,
    });

    console.log("Task 1 (Threshold sensitivity) PASS");
}

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------
export async function testSemanticChunking() {
    const model = EMBEDDING_MODELS.find((m) => m.id === DEFAULT_EMBEDDING_MODEL);
    const tokenCounter = new TransformersTokenCounter({ modelId: model.modelId });
    const provider = new TransformersEmbeddingProvider();
    const service = new ChunkingService();

    try {
        runConfigTests();
        runCosineSimilarityTests();

        await tokenCounter.initialize();
        await runSentenceEmbeddingTests(tokenCounter);
        await runSemanticBoundaryTests(tokenCounter);
        await runLimitsOverlapAndIntegrityTests(tokenCounter);

        const initStart = performance.now();
        await provider.initialize({ modelId: model.modelId });
        const modelInitializationMs = Number((performance.now() - initStart).toFixed(2));

        await runThresholdSensitivityTest(service, tokenCounter, provider);
        await runModelCompatibilityAndCalibration(service, tokenCounter, provider);
        await runPerformanceTests(service, tokenCounter, provider, modelInitializationMs);

        console.log("ALL SEMANTIC-CHUNKING TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("Semantic-chunking test failed:", error);
        throw error;
    } finally {
        await tokenCounter.dispose();
        await provider.dispose();
    }
}