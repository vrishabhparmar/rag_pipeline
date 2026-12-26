import { useState } from "react";
import { ingestionService } from "../../services/pipeline/pipelineClient";
import DocumentUploader from "../documents/DocumentUploader";
import DocumentList from "../documents/DocumentList";
import DocumentDetails from "../documents/DocumentDetails";
import ChunkList from "../chunks/ChunkList";
import ChunkInspector from "../chunks/ChunkInspector";

const PROJECT_ID = "default-project";

export function WorkspaceTestView() {
    const [selectedDocumentId, setSelectedDocumentId] = useState(null);
    const [selectedChunkSetId, setSelectedChunkSetId] = useState(null);
    const [selectedChunkId, setSelectedChunkId] = useState(null);
    const [uploadMessage, setUploadMessage] = useState("");

    const handleFileValidated = async ({ file }) => {
        setUploadMessage("Ingesting PDF...");
        const res = await ingestionService.ingest({
            file,
            projectId: PROJECT_ID,
        });
        setSelectedDocumentId(res.documentId);
        setSelectedChunkSetId(null);
        setSelectedChunkId(null);
        setUploadMessage(
            res.duplicate ? "Duplicate PDF detected (reused existing revision)." : "PDF ingested!"
        );
    };

    return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px", padding: "16px" }}>
            <div>
                <DocumentUploader onFileValidated={handleFileValidated} />
                {uploadMessage && <p>{uploadMessage}</p>}
                <DocumentList
                    projectId={PROJECT_ID}
                    selectedDocumentId={selectedDocumentId}
                    onSelectDocument={(id) => {
                        setSelectedDocumentId(id);
                        setSelectedChunkSetId(null);
                        setSelectedChunkId(null);
                    }}
                />
            </div>

            <div>
                <DocumentDetails
                    documentId={selectedDocumentId}
                    selectedChunkSetId={selectedChunkSetId}
                    onSelectChunkSet={(setId) => {
                        setSelectedChunkSetId(setId);
                        setSelectedChunkId(null);
                    }}
                />
                <ChunkList
                    chunkSetId={selectedChunkSetId}
                    selectedChunkId={selectedChunkId}
                    onSelectChunk={(chunk) => setSelectedChunkId(chunk.id)}
                />
            </div>

            <div>
                <ChunkInspector
                    chunkId={selectedChunkId}
                    onSelectChunkId={setSelectedChunkId}
                />
            </div>
        </div>
    );
}