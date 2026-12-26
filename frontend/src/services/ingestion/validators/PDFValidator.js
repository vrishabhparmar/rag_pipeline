/**
 * PDF Validation rules
 * 
 * 1. File Missing            Reject
 * 2. Empty File              Reject
 * 3. File larger than 25MB   Reject
 * 4. Wrong Extension         Reject
 * 5. Wrong MIME              Reject
 * 6. Invalid PDF signature   Reject
 * 7. Valid PDF signature     Continue to PDF parsing
 * 
 */


/** Max file size */
const MAX_PDF_SIZE = 25 * 1024 * 1024; // 25 MB

/** PDF file signature header */
const PDF_SIGNATURE = "%PDF-";

/** Custom error class for PDF validation errors */
export class PDFValidationError extends Error {
    constructor(message, code) {
        super(message);
        this.name = "PDFValidationError";
        this.code = code;
    }
}

/** PDF validation class */
export class PDFValidator {
    /**  */
    static async validate(file, { maxFileSize = 25 * 1024 * 1024 } = {}) {
        if (!(file instanceof File)) {
            throw new PDFValidationError(
                "Please select a valid file.",
                "INVALID_FILE"
            );
        }

        if (file.size === 0) {
            throw new PDFValidationError(
                "The selected file is empty.",
                "EMPTY_FILE"
            );
        }

        if (file.size > maxFileSize) {
            throw new PDFValidationError(
                "PDF size cannot exceed 25 MB.",
                "FILE_TOO_LARGE"
            );
        }

        const extension = file.name
            .split(".")
            .pop()
            .toLowerCase();

        if (extension !== "pdf") {
            throw new PDFValidationError(
                "Only PDF files are supported.",
                "UNSUPPORTED_FORMAT"
            );
        }

        if (
            file.type &&
            file.type !== "application/pdf"
        ) {
            throw new PDFValidationError(
                "Invalid PDF MIME type.",
                "INVALID_MIME_TYPE"
            );
        }

        // Read only the first 5 bytes to check for PDF signature.
        const headerBuffer = await file.slice(0, 5).arrayBuffer();

        const header = new TextDecoder().decode(headerBuffer);

        if (header !== PDF_SIGNATURE) {
            throw new PDFValidationError(
                "The file does not contain a valid PDF signature.",
                "INVALID_PDF_SIGNATURE"
            );
        }

        return {
            valid: true,
            name: file.name,
            size: file.size,
            mimeType: file.type || "application/pdf"
        };
    }
}
