/**
 * Split text into sentences using Intl.Segmenter while preserving exact UTF-16 source offsets.
 *
 * @param {string} text
 * @param {string} [locale]
 * @returns {Array<{ text: string, startOffset: number, endOffset: number }>}
 */
export function splitIntoSentences(text, locale = globalThis.navigator?.language || "en") {
    if (typeof text !== "string") {
        throw new TypeError("Text must be a string.");
    }

    if (!text.trim()) {
        return [];
    }

    const segmenter = new Intl.Segmenter(locale, {
        granularity: "sentence",
    });

    const sentences = [];

    for (const { segment, index } of segmenter.segment(text)) {
        if (!segment.trim()) {
            continue;
        }

        sentences.push({
            text: segment,
            startOffset: index,
            endOffset: index + segment.length,
        });
    }

    return sentences;
}