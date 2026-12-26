import { IngestionService } from "../../services/ingestion/IngestionService";
import { db } from "../../services/storage/db/schema";

function assert(condition, message) {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
}

async function getTableCounts() {
    const [documents, revisions, contents] = await Promise.all([
        db.documents.count(),
        db.documentRevisions.count(),
        db.documentContents.count(),
    ]);
    return { documents, revisions, contents };
}

export function ingestionTest() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";

    input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;

        const ingestionService = new IngestionService();
        // Unique projectId per run so Scenario 1 always starts clean
        const projectId = `test-project-${Date.now()}`;

        try {
            // --- Scenario 1: Upload a new PDF and verify all 3 records ---
            const before1 = await getTableCounts();

            const firstResult = await ingestionService.ingest({
                file,
                projectId,
                onProgress: (progress) => {
                    console.log("Extraction progress:", progress);
                },
            });

            assert(firstResult.success === true, "Expected first ingest to succeed.");
            assert(firstResult.duplicate === false, "Expected duplicate=false on first upload.");

            const after1 = await getTableCounts();
            assert(after1.documents === before1.documents + 1, "Expected +1 document record.");
            assert(after1.revisions === before1.revisions + 1, "Expected +1 revision record.");
            assert(after1.contents === before1.contents + 1, "Expected +1 content record.");

            const [doc, rev, content] = await Promise.all([
                db.documents.get(firstResult.documentId),
                db.documentRevisions.get(firstResult.revisionId),
                db.documentContents.get(firstResult.revisionId),
            ]);

            assert(Boolean(doc) && doc.currentRevisionId === firstResult.revisionId, "Document record invalid or missing.");
            assert(Boolean(rev) && rev.documentId === firstResult.documentId && rev.projectId === projectId, "Revision record invalid or missing.");
            assert(Boolean(content) && content.revisionId === firstResult.revisionId && typeof content.fullText === "string", "Content record invalid or missing.");

            console.log("Scenario 1 PASS:", { firstResult, doc, rev, content });

            // --- Scenario 2: Upload the same PDF again and verify no new records ---
            const secondResult = await ingestionService.ingest({
                file,
                projectId,
                onProgress: (progress) => {
                    console.log("Duplicate check progress:", progress);
                },
            });

            assert(secondResult.success === true, "Expected duplicate ingest to succeed.");
            assert(secondResult.duplicate === true, "Expected duplicate=true on second upload.");
            assert(secondResult.documentId === firstResult.documentId, "Expected same documentId.");
            assert(secondResult.revisionId === firstResult.revisionId, "Expected same revisionId.");

            const after2 = await getTableCounts();
            assert(after2.documents === after1.documents, "Expected no new document records.");
            assert(after2.revisions === after1.revisions, "Expected no new revision records.");
            assert(after2.contents === after1.contents, "Expected no new content records.");

            console.log("Scenario 2 PASS (no new records created):", { secondResult, counts: after2 });
        } catch (error) {
            console.error("Ingestion test failed:", error);
        }
    };

    input.click();
}