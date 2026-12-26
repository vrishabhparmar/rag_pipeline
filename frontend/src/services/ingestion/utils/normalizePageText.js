/**
 * Text Normalizer 
 * 
 * 1. Convert non-breaking spaces to ordinary spaces.
 * 2.  Normalize Unicode to NFC.
 * 3. Replace tabs and repeated horizontal whitespace.
 * 4. Collapse excessive blank lines into paragraph breaks.
 * 5. Trim leading and trailing whitespace.
 * 6. It should not remove punctuation, join hyphenated words, or flatten all line breaks.
 */


export function normalizePageText(rawText) {
    if (typeof rawText !== "string") {
        throw new TypeError("Expected page text to be a string");
    }

    let text = rawText;

    // Normalize Unicode characters.
    text = text.normalize("NFC");

    // Normalize line endings.
    text = text.replace(/\r\n?/g, "\n");

    // Normalize non-breaking spaces.
    text = text.replace(/\u00A0/g, " ");

    // Remove horizontal whitespace immediately before line breaks.
    text = text.replace(/[ \t]+\n/g, "\n");

    // Remove horizontal whitespace immediately after line breaks.
    text = text.replace(/\n[ \t]+/g, "\n");

    // Collapse repeated horizontal whitespace.
    text = text.replace(/[ \t\f\v]+/g, " ");

    // Preserve paragraph breaks, but remove excessive blank lines.
    text = text.replace(/\n{3,}/g, "\n\n");

    return text.trim();
}
