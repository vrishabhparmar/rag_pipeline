
import Dexie from "dexie";

export const db = new Dexie("rag-studio");

/**
 * 
 * &id means a unique primary key.
 * [projectId+status] means a compound index.
 * &[chunkId+modelKey] means a unique compound index
 * We can query using indexed fields without scanning every record.
 * 
 */

db.version(1).stores({
    projects:
        "&id, updatedAt",

    documents:
        "&id, projectId, [projectId+status], [projectId+sourceType], updatedAt",

    documentRevisions:
        "&id, documentId, contentHash, [documentId+contentHash], createdAt",

    documentContents:
        "&revisionId",

    chunkSets:
        "&id, projectId, documentRevisionId, processingRunId,status, createdAt",

    chunks:
        "&id, projectId, chunkSetId, documentRevisionId, &[chunkSetId+position]",

    embeddings:
        "&id, &[chunkId+modelKey], projectId, modelKey",

    experiments:
        "&id, projectId, updatedAt",

    pipelineRuns:
        "&id, projectId, experimentId, [projectId+status], [projectId+startedAt]",

    runEvents:
        "&id, runId, [runId+timestamp], level, stage",

    evaluationDatasets:
        "&id, projectId",

    evaluationCases:
        "&id, datasetId, [datasetId+order]",

    evaluationResults:
        "&id, runId, datasetId, caseId, [runId+caseId]"
});
