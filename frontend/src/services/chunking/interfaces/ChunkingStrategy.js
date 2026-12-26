/** @abstract */
export class ChunkingStrategy {
    /**
     * @param {{
     *   pages: Array<{ pageNumber: number, text: string }>,
     *   tokenCounter: import("./tokenCounter").TokenCounter,
     *   config: Object
     * }} params
     * @returns {Array<{ text: string, tokenCount: number, metadata: { startPage: number, endPage: number, warning?: string } }>}
     */
    chunk({ pages, tokenCounter, config }) {
        throw new Error("chunk() must be implemented");
    }
}