import { AutoTokenizer } from "@huggingface/transformers";
import { TokenCounter } from "../interfaces/tokenCounter";

export class TransformersTokenCounter extends TokenCounter {
    constructor({ modelId } = {}) {
        super();
        if (typeof modelId !== "string" || !modelId.trim()) throw new Error("A valid modelId is required");
        this.modelId = modelId;
        this.tokenizer = null;
        this.initPromise = null;
    }

    initialize() {
        if (this.tokenizer) return Promise.resolve();
        if (this.initPromise) return this.initPromise;

        // TODO: Deduplicate concurrent initialize() calls (e.g., store an in-flight this.initPromise and clear it in finally) so two callers don't download the tokenizer twice.
        this.initPromise = (async () => {
            try {
                this.tokenizer = await AutoTokenizer.from_pretrained(
                    this.modelId
                );
            } catch (error) {
                this.tokenizer = null;
                throw new Error(`Failed to load tokenizer for "${this.modelId}": ${error.message}`);
            } finally {
                this.initPromise = null;
            }
        })();

        return this.initPromise;
    }

    encode(text) {
        this.ensureInitialized();

        if (typeof text !== "string") {
            throw new TypeError("Text must be a string");
        }

        /** 
         * The add_special_tokens option is used to add special tokens (like [CLS] and [SEP]) to the input.
         * Setting it to false ensures that the tokenizer does not add any special tokens to the input, 
         * which is important for accurate token counting.
         */
        return Array.from(this.tokenizer.encode(text, { add_special_tokens: false }));
    }

    count(text) {
        return this.encode(text).length;
    }

    decode(tokenIds) {
        this.ensureInitialized();

        if (tokenIds.length === 0) return ""

        /** checks if it is an Array of Non-negative Integers */
        if (!Array.isArray(tokenIds) || tokenIds.some((id) => !Number.isInteger(id) || id < 0)) {
            throw new TypeError("Token IDs must be an array of non-negative integers.");
        }

        return this.tokenizer.decode(tokenIds, {
            skip_special_tokens: true,
        });
    }

    ensureInitialized() {
        if (!this.tokenizer) {
            throw new Error("Tokenizer has not been initialized");
        }
    }

    async dispose() {
        // No GPU model is loaded by this class.
        // Release our reference to the tokenizer.
        this.tokenizer = null;
        this.initPromise = null
    }
}