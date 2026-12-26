/**
 * TokenCounter is a small utility responsible for answering three questions
 * 1. encode(text): Convert text into tokenIDs
 * 2. decode(tokenIDs): Convert tokenIDs into text
 * 3. count(text): Count the number of tokens in a text
 * 
 * Why do we need this abstraction?
 * Because our chunking strategies should not need to know which tokenizer is being used.
 * The chunker asks tokenCounter how many tokens are in the text. 
 * It doesn't need to know whether the tokenizer belongs to MiniLM, Qwen, or another model.
 * 
 * @abstract
 */
export class TokenCounter {
    /** @returns {Promise<void>} */
    async initialize() {
        throw new Error("initialize() must be implemented");
    }

    /**
     * 
     * @param {string} text 
     * @returns {number[]} Array of token IDs
     */
    encode(text) {
        throw new Error("encode() must be implemented");
    }

    /**
     * 
     * @param {string} text 
     * @return {number}
     */
    count(text) {
        throw new Error("count() must be implemented");
    }

    /**
     * 
     * @param {number[]} tokenIds 
     * @returns {string} Text decoded from token IDs
     */
    decode(tokenIds) {
        throw new Error("decode() must be implemented");
    }

    /**
     * @returns {Promise<void>}
     */
    async dispose() {
        throw new Error("dispose() must be implemented");
    }
}