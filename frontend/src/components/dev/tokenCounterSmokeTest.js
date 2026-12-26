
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

// Helper for cosine similarity (vectors are already L2-normalized, so dot product = cosine)
function cosineSimilarity(a, b) {
    return a.reduce((sum, val, i) => sum + val * b[i], 0);
}

export async function testTokenCounter() {
    const model = EMBEDDING_MODELS.find(
        (item) => item.id === DEFAULT_EMBEDDING_MODEL
    );

    // 1. Constructor validation
    assertThrows(() => new TransformersTokenCounter(), Error, "Missing args should throw");
    assertThrows(() => new TransformersTokenCounter({ modelId: "   " }), Error, "Blank modelId should throw");
    console.log("1. Constructor validation PASS");

    const counter = new TransformersTokenCounter({ modelId: model.modelId });
    const embeddingProvider = new TransformersEmbeddingProvider({ modelId: model.modelId });

    try {
        // 2. Uninitialized guards
        assertThrows(() => counter.encode("hello"), Error, "encode() before initialize() should throw");
        assertThrows(() => counter.count("hello"), Error, "count() before initialize() should throw");
        assertThrows(() => counter.decode([101]), Error, "decode() before initialize() should throw");
        console.log("2. Uninitialized guards PASS");

        // 3. Concurrent initialize() deduplication + idempotent re-call
        const p1 = counter.initialize();
        const p2 = counter.initialize();
        assert(p1 === p2, "Concurrent initialize() calls should share the same in-flight promise");
        await Promise.all([p1, p2]);
        await counter.initialize(); // Should return immediately
        console.log("3. Concurrent initialize() deduplication PASS");

        // 4. Empty string & basic encode/count (add_special_tokens: false)
        assert(counter.encode("").length === 0, "Empty string should encode to 0 tokens");
        assert(counter.count("") === 0, "Empty string count should be 0");

        const sampleText = "Retrieval Augmented Generation splits documents into chunks.";
        const tokens = counter.encode(sampleText);
        const tokenCount = counter.count(sampleText);

        assert(Array.isArray(tokens) && tokens.length > 0, "encode() should return non-empty array");
        assert(tokens.every((id) => Number.isInteger(id) && id >= 0), "All encoded token IDs should be non-negative integers");
        assert(tokenCount === tokens.length, "count() must match encode().length");
        console.log("4. Encode & count PASS:", { tokenCount, tokens });

        // 5. Decode & round-trip (MiniLM is uncased, so compare lowercase)
        assert(counter.decode([]) === "", "decode([]) should return empty string");
        const decoded = counter.decode(tokens);
        assert(
            decoded.toLowerCase().includes("retrieval augmented generation"),
            `Decoded text mismatch: "${decoded}"`
        );
        console.log("5. Decode round-trip PASS:", decoded);

        // 6. Invalid input checks
        assertThrows(() => counter.encode(123), TypeError, "encode(123) should throw TypeError");
        assertThrows(() => counter.encode(null), TypeError, "encode(null) should throw TypeError");
        assertThrows(() => counter.decode("not-an-array"), TypeError, "decode(string) should throw TypeError");
        assertThrows(() => counter.decode(null), TypeError, "decode(null) should throw TypeError");
        assertThrows(() => counter.decode([-1]), TypeError, "decode([-1]) should throw TypeError");
        assertThrows(() => counter.decode([1.5]), TypeError, "decode([1.5]) should throw TypeError");
        assertThrows(() => counter.decode([NaN]), TypeError, "decode([NaN]) should throw TypeError");
        assertThrows(() => counter.decode(["10"]), TypeError, "decode(['10']) should throw TypeError");
        console.log("6. Invalid input checks PASS");

        // 7. Dispose & post-dispose guard
        await counter.dispose();
        assertThrows(() => counter.encode("after dispose"), Error, "encode() after dispose() should throw");
        console.log("7. Dispose & post-dispose guard PASS");

        // 8. Re-initialize after dispose
        await counter.initialize();
        assert(counter.count("hello world") > 0, "Should work after re-initializing");
        console.log("8. Re-initialize after dispose PASS");

        /** 9. 
         * tokenizer and embedding provider should use same model repository 
         * The same tokenizer configuration.
         * Compatible special-token handling
         * The same truncation behavior.
         * 
         * We want to ensure the embedding provider doesn't silently truncate content that the TokenCounter counted.
        */

        const initInfo = await embeddingProvider.initialize({ modelId: model.modelId });

        assert(
            counter.modelId === embeddingProvider.modelId,
            `Model mismatch: counter=${counter.modelId}, provider=${embeddingProvider.modelId}`
        );
        console.log("9. Compatibility check PASS:", {
            modelId: counter.modelId,
            providerStatus: initInfo.status,
        });

        /**
         * 10. Verify the model input limit
         */
        const tokenizerMaxLength = counter.tokenizer.model_max_length;
        const specialTokensOverhead = 2; // [CLS] and [SEP]
        const effectiveMaxContentTokens = tokenizerMaxLength - specialTokensOverhead;

        console.log("10. Model input limits:", {
            tokenizerModel: counter.modelId,
            modelMaxLength: tokenizerMaxLength,
            specialTokensOverhead,
            effectiveMaxContentTokens,
            providerInitInfo: initInfo,
        });

        assert(
            Number.isInteger(tokenizerMaxLength) && tokenizerMaxLength > 0,
            "Expected a valid positive model_max_length"
        );

        /**
         * 11. Test long-text behavior (300–400 tokens) & detect silent truncation
         * 
         * To prove whether the embedding pipeline silently truncates at 256 vs. 512 tokens, embed two texts that share the exact same ~320-token prefix but have completely different endings:

        If the pipeline truncated at 256, both endings are cut off and the two vectors will be identical (cosineSimilarity ≈ 1.0).
        If the pipeline kept all ~350 tokens (e.g. model_max_length === 512), the vectors will differ (cosineSimilarity < 0.999).
         */

        const baseChunk = "Retrieval augmented generation retrieves relevant context. ".repeat(38);
        const textA = baseChunk + "Conclusion: quantum computing uses qubits.";
        const textB = baseChunk + "Conclusion: sourdough bread requires fermentation.";

        const countA = counter.count(textA);
        const countB = counter.count(textB);

        assert(countA >= 300 && countA <= 450, `Expected ~300-400 tokens, got ${countA}`);
        assert(countB >= 300 && countB <= 450, `Expected ~300-400 tokens, got ${countB}`);

        // Explicitly check against the known effective limit
        const exceedsLimit = countA > effectiveMaxContentTokens;

        const [vecA, vecB] = await embeddingProvider.embed([textA, textB]);
        const similarity = cosineSimilarity(vecA, vecB);
        const wasTruncated = similarity > 0.9999;

        console.log("11. Long-text behavior:", {
            countA,
            countB,
            effectiveMaxContentTokens,
            exceedsLimit,
            similarity: Number(similarity.toFixed(6)),
            wasTruncated,
        });

        // If within effectiveMaxContentTokens, tail differences must NOT be lost
        if (!exceedsLimit) {
            assert(!wasTruncated, "Content within model limit appears to have been silently truncated!");
        }




        return { passed: true };
    } finally {
        await counter.dispose();
    }
}