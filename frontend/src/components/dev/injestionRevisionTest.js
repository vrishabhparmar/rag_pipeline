import { IngestionService } from "../../services/ingestion/IngestionService";
import { db } from "../../services/storage/db/schema";

function assert(condition, message) {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
}

export function ingestionRevisionTest() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";
    input.multiple = true;

    input.onchange = async () => {
        const files = Array.from(input.files || []);
        if (files.length < 2) {
            console.warn("Please select 2 different PDF files (hold Cmd while clicking).");
            return;
        }

        const originalFile = files[0];
        const rawSecondFile = files[1];

        // Give the second PDF the exact same filename as the first
        const modifiedFile = new File([rawSecondFile], originalFile.name, {
            type: rawSecondFile.type || "application/pdf",
        });

        const ingestionService = new IngestionService();
        const projectId = `test-revision-${Date.now()}`;

        try {
            const first = await ingestionService.ingest({
                file: originalFile,
                projectId,
            });

            const second = await ingestionService.ingest({
                file: modifiedFile, // Same filename, different PDF content
                projectId,
            });

            console.log({ first, second });

            const documents = await db.documents
                .where("projectId")
                .equals(projectId)
                .toArray();

            const revisions = await db.documentRevisions
                .where("documentId")
                .equals(first.documentId)
                .toArray();

            console.log({
                documentCount: documents.length,
                revisionCount: revisions.length,
                currentRevisionId: documents[0]?.currentRevisionId,
            });

            // Assertions
            assert(first.success && !first.duplicate, "First ingest should create a new document.");
            assert(second.success && !second.duplicate, "Second ingest should not be marked duplicate.");
            assert(second.documentId === first.documentId, "Expected same documentId for same filename.");
            assert(second.revisionId !== first.revisionId, "Expected a new revisionId.");
            assert(documents.length === 1, `Expected 1 document, got ${documents.length}.`);
            assert(revisions.length === 2, `Expected 2 revisions, got ${revisions.length}.`);
            assert(
                documents[0].currentRevisionId === second.revisionId,
                "Expected document.currentRevisionId to point to the second revision."
            );

            const [firstContent, secondContent] = await Promise.all([
                db.documentContents.get(first.revisionId),
                db.documentContents.get(second.revisionId),
            ]);
            assert(Boolean(firstContent) && Boolean(secondContent), "Expected both revision contents to be stored.");

            console.log("Revision test PASS!");
        } catch (error) {
            console.error("Revision test failed:", error);
        }
    };

    input.click();
}