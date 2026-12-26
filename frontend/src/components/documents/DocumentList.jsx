import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../services/storage/db/schema";

export default function DocumentList({
    projectId,
    selectedDocumentId,
    onSelectDocument,
}) {
    const documents = useLiveQuery(
        () =>
            db.documents
                .where("projectId")
                .equals(projectId)
                .reverse()
                .sortBy("updatedAt"),
        [projectId]
    );

    const handleDeleteDocument = async (event, doc) => {
        event.stopPropagation();

        const revisions = await db.documentRevisions
            .where("documentId")
            .equals(doc.id)
            .toArray();
        const revisionIds = revisions.map((r) => r.id);

        const chunkSets = await db.chunkSets
            .where("documentRevisionId")
            .anyOf(revisionIds.length ? revisionIds : ["__none__"])
            .toArray();
        const chunkSetIds = chunkSets.map((s) => s.id);

        const chunkIds = chunkSetIds.length
            ? await db.chunks.where("chunkSetId").anyOf(chunkSetIds).primaryKeys()
            : [];
        const chunkIdSet = new Set(chunkIds);

        await db.transaction(
            "rw",
            db.documents,
            db.documentRevisions,
            db.documentContents,
            db.chunkSets,
            db.chunks,
            db.embeddings,
            async () => {
                if (chunkIds.length > 0) {
                    await db.embeddings
                        .where("projectId")
                        .equals(doc.projectId)
                        .filter((e) => chunkIdSet.has(e.chunkId))
                        .delete();
                    await db.chunks.bulkDelete(chunkIds);
                }
                if (chunkSetIds.length > 0) {
                    await db.chunkSets.bulkDelete(chunkSetIds);
                }
                if (revisionIds.length > 0) {
                    await db.documentContents.bulkDelete(revisionIds);
                    await db.documentRevisions.bulkDelete(revisionIds);
                }
                await db.documents.delete(doc.id);
            }
        );

        if (selectedDocumentId === doc.id) {
            onSelectDocument?.(null);
        }
    };

    if (!documents) {
        return <p>Loading documents...</p>;
    }

    if (documents.length === 0) {
        return <p>No documents uploaded yet.</p>;
    }

    return (
        <div>
            <h3>Documents ({documents.length})</h3>
            <ul>
                {documents.map((doc) => {
                    const isSelected = doc.id === selectedDocumentId;
                    return (
                        <li
                            key={doc.id}
                            onClick={() => onSelectDocument?.(doc.id)}
                            style={{
                                cursor: "pointer",
                                fontWeight: isSelected ? "bold" : "normal",
                            }}
                        >
                            <span>{doc.name}</span>{" "}
                            <small>[{doc.status}]</small>{" "}
                            <small>{new Date(doc.updatedAt).toLocaleString()}</small>{" "}
                            <button
                                type="button"
                                onClick={(e) => handleDeleteDocument(e, doc)}
                            >
                                Delete
                            </button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}