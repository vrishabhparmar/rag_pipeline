
import { useRef, useState } from "react";

import { PDFValidator } from
    "../../services/ingestion/validators/PDFValidator";

import { generateContentHash } from
    "../../services/ingestion/utils/generateContentHash";

export default function DocumentUploader({
    onFileValidated,
    maxFileSize = 25 * 1024 * 1024
}) {
    const fileInputRef = useRef(null);

    const [status, setStatus] = useState("idle");
    const [selectedFile, setSelectedFile] = useState(null);
    const [error, setError] = useState(null);

    const handleFile = async (file) => {
        if (!file) return;

        setSelectedFile(null);
        setError(null);
        setStatus("validating");

        try {
            const validation = await PDFValidator.validate(
                file,
                { maxFileSize }
            );

            const contentHash = await generateContentHash(file);

            const result = {
                file,
                contentHash,
                metadata: validation
            };

            setSelectedFile(result);
            setStatus("success");

            onFileValidated?.(result);
        } catch (err) {
            setSelectedFile(null);
            setError({
                message: err.message,
                code: err.code || "UNKNOWN_ERROR"
            });
            setStatus("error");
        }
    };

    const handleInputChange = (event) => {
        const file = event.target.files?.[0];

        handleFile(file);

        // Allows selecting the same file again.
        event.target.value = "";
    };

    const openFilePicker = () => {
        fileInputRef.current?.click();
    };

    const formatFileSize = (bytes) => {
        if (bytes < 1024 * 1024) {
            return `${(bytes / 1024).toFixed(1)} KB`;
        }

        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    };

    return (
        <div className="document-uploader">
            <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                hidden
                onChange={handleInputChange}
            />

            <div
                className="upload-dropzone"
                onClick={openFilePicker}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openFilePicker();
                    }
                }}
            >
                <h3>Upload a PDF document</h3>
                <p>Select a PDF file to begin ingestion.</p>
                <button type="button">
                    Choose PDF
                </button>
                <small>Maximum file size: 25 MB</small>
            </div>

            {status === "validating" && (
                <p>Validating document...</p>
            )}

            {status === "error" && (
                <div className="upload-error" role="alert">
                    <strong>Upload failed</strong>
                    <p>{error.message}</p>
                    <small>Error code: {error.code}</small>
                </div>
            )}

            {status === "success" && selectedFile && (
                <div className="upload-success">
                    <h4>PDF validated successfully</h4>

                    <p>{selectedFile.file.name}</p>

                    <p>
                        Size: {formatFileSize(selectedFile.file.size)}
                    </p>

                    <p>
                        SHA-256: {selectedFile.contentHash}
                    </p>
                </div>
            )}
        </div>
    );
}
