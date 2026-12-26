/**
 * Split text into paragraphs on blank lines (\n\n or \r\n\r\n) while
 * preserving exact UTF-16 source offsets.
 *
 * @param {string} text
 * @returns {Array<{ text: string, startOffset: number, endOffset: number }>}
 */
export function splitIntoParagraphs(text) {
    if (typeof text !== "string") {
        throw new TypeError("Text must be a string.");
    }

    if (!text.trim()) {
        return [];
    }

    const paragraphs = [];
    const separatorRegex = /\r?\n[ \t]*\r?\n+/g;
    let cursor = 0;

    const pushSegment = (rawStart, rawEnd) => {
        const raw = text.slice(rawStart, rawEnd);
        if (!raw.trim()) return;

        const leadingWhitespace = raw.match(/^\s*/)?.[0].length ?? 0;
        const trailingWhitespace = raw.match(/\s*$/)?.[0].length ?? 0;

        const startOffset = rawStart + leadingWhitespace;
        const endOffset = rawEnd - trailingWhitespace;

        paragraphs.push({
            text: text.slice(startOffset, endOffset),
            startOffset,
            endOffset,
        });
    };

    for (const match of text.matchAll(separatorRegex)) {
        pushSegment(cursor, match.index);
        cursor = match.index + match[0].length;
    }

    pushSegment(cursor, text.length);

    return paragraphs;
}