import { db } from "../storage/db/schema.js";
import { PDFValidator } from "./validators/PDFValidator.js";
import { generateContentHash } from "./utils/generateContentHash.js";
import { PDFParser } from "./parser/PdfParser.js";

export class IngestionService {
    constructor() {
        this.parser = new PDFParser();
    }

    async ingest({ file, projectId, onProgress }) {
        if (!projectId) {
            throw new Error("Project ID is required");
        }

        // 1. Validate the uploaded file.
        PDFValidator.validate(file);

        // 2. Generate a hash from the file bytes.
        const contentHash = await generateContentHash(file);

        // 3. Check for identical content in this project.
        const existingRevisions = await db.documentRevisions
            .where("contentHash")
            .equals(contentHash)
            .toArray();

        const duplicate = existingRevisions.find(
            revision => revision.projectId === projectId
        );

        if (duplicate) {
            const document = await db.documents.get(duplicate.documentId);

            return {
                success: true,
                duplicate: true,
                documentId: duplicate.documentId,
                revisionId: duplicate.id,
                documentName: document?.name,
            };
        }

        // Check for existing logical document with the same filename
        const existingDocument = await db.documents
            .where("projectId")
            .equals(projectId)
            .filter(doc => doc.name === file.name)
            .first();

        // 4. Extract PDF content before opening the transaction.
        const parsed = await this.parser.parse(file, { onProgress });

        const now = Date.now();

        const revisionId = crypto.randomUUID();
        const documentId = existingDocument?.id ?? crypto.randomUUID();

        // 5. Prepare the revision record.
        const revision = {
            id: revisionId,
            documentId,
            projectId,
            contentHash,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type || "application/pdf",
            pageCount: parsed.pageCount,
            createdAt: now,
        };

        // 6. Prepare the content record.
        const content = {
            revisionId,
            originalFile: file,
            fullText: parsed.fullText,
            pages: parsed.pages,
            metadata: parsed.metadata,
            statistics: parsed.statistics,
        };

        // 7. Prepare the document record.
        const document = {
            id: documentId,
            projectId,
            name: file.name,
            sourceType: "pdf",
            status: "ready",
            currentRevisionId: revisionId,
            createdAt: existingDocument?.createdAt ?? now,
            updatedAt: now,
        };

        // 8. Persist everything atomically.
        await db.transaction(
            "rw",
            db.documents,
            db.documentRevisions,
            db.documentContents,
            async () => {
                await db.documents.put(document);
                await db.documentRevisions.add(revision);
                await db.documentContents.add(content);
            }
        );

        return {
            success: true,
            duplicate: false,
            documentId,
            revisionId,
            pageCount: parsed.pageCount,
        };
    }
}