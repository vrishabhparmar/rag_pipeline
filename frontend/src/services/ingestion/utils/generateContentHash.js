/**
 * Generates SHA-256 hash of a file.
 * @param {File} file - The file to generate the hash for.
 * @returns {Promise<string>} This returns a 64-character hexadecimal hash. For Identical files the hash will be same. 
 */
export async function generateContentHash(file) {
    if (!(file instanceof Blob)) {
        throw new Error("Expected a file or Blob.");
    }

    const buffer = await file.arrayBuffer();

    const hashBuffer = await crypto.subtle.digest(
        "SHA-256",
        buffer
    );

    const hashArray = Array.from(new Uint8Array(hashBuffer));

    return hashArray
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}
