# Database design 

Objective: Design the local database that will store RAG Studio's documents, extracted content, chunks, embeddings, experiments, execution history and evaluation results.

Technology selection
1. Dexie.js
- Simpler database operations 
- Easier schema and index management.
- Transaction support.
- Database version migrations.
- Convenient querying.
- Works directly in the browser.

We will be using
- IndexedDB as the actual DB
- Dexie.js as the abstraction layer on top of it.
- Float32 array to store embeddings.
- Blob storage for original uploaded files

### Database will be divided into three logical groups
1. Projects and source management
- projects
represents users workspace
```json
{
  id: "project_001",
  name: "My RAG Project",
  description: "Experimenting with RAG",
  createdAt: 1734000000000,
  updatedAt: 1734000000000
}

```
- documents
Stores document metadata, not the full document contents

```json
{
  id: "doc_001",
  projectId: "project_001",

  name: "company-policy.pdf",
  sourceType: "upload",
  mimeType: "application/pdf",
  size: 2500000,

  status: "processed",
  activeRevisionId: "revision_001",

  createdAt: 1734000000000,
  updatedAt: 1734000000000
}
```

- documentRevisions

Why do we need Revision?? Suppose a user replaces a document or changes its contents. We shouldn't silently
overwrite the previous processing history

```json

{
  id: "revision_001",
  documentId: "doc_001",

  contentHash: "sha256-hash",
  status:"processing | uploaded | ready | failed | superseded", 
  parserType: "pdf",

  pageCount: 12,
  extractionStatus: "completed",

  createdAt: 1734000000000
}
```

- documentContents
Stores the actual document data separately.

```json
{
  revisionId: "revision_001",

  originalBlob: Blob,
  extractedText: "The complete extracted document text...",

  metadata: {
    pageCount: 12,
    language: "en"
  }
}

```

The primary key is revisionId, giving each revision one associated content record.
This separation keeps frequently queried document metadata lightweight.

2. RAG processing
- chunkSets
A chunk set represents the output of one particular chunking configuration applied to a document revision.

Why not store chunking configuration directly in the document?

Because we want to compare multiple strategies without overwriting existing chunks.

```json
{
  id: "chunkset_001",

  projectId: "project_001",
  documentRevisionId: "revision_001",

  strategy: "recursive",
  chunkSize: 512,
  chunkOverlap: 50,

  totalChunks: 24,
  processingRunId: "run_001",

  createdAt: 1734000000000
}

```
- chunks
Stores individual chunks.

```json

{
  id: "chunk_001",

  projectId: "project_001",
  chunkSetId: "chunkset_001",
  documentRevisionId: "revision_001",

  content: "The policy provides coverage for...",

  position: 0,
  startOffset: 0,
  endOffset: 480,

  tokenCount: 112,

  metadata: {
    pageNumber: 1,
    sourceName: "company-policy.pdf"
  },

  createdAt: 1734000000000
}

```

- embeddings
This table stores vector representations separately from chunks.

```json
{
  id: "embedding_001",

  projectId: "project_001",
  chunkId: "chunk_001",

  modelKey: "all-MiniLM-L6-v2",
  dimensions: 384,
  normalized: true,

  vector: new Float32Array([
    0.12,
    0.34,
    0.56
    // Remaining dimensions...
  ]),

  createdAt: 1734000000000
}

```

Why separate embeddings from chunks?

Imagine generating embeddings using two models:
- Model A produces 384-dimensional vectors.
- Model B produces 768-dimensional vectors.

We should be able to associate both embeddings with the same chunk.

3. Experiment tracking and evaluation
- experiments
Stores saved RAG configurations.
```json

{
  id: "experiment_001",
  projectId: "project_001",

  name: "Recursive chunking experiment",

  config: {
    chunking: {
      strategy: "recursive",
      chunkSize: 512,
      chunkOverlap: 50
    },

    embedding: {
      provider: "transformers",
      model: "all-MiniLM-L6-v2"
    },

    retrieval: {
      strategy: "vector",
      topK: 5
    },

    reranking: {
      enabled: false
    },

    generation: {
      provider: "webllm",
      model: "selected-model"
    }
  },

  createdAt: 1734000000000,
  updatedAt: 1734000000000
}
```

The configuration is a snapshot. Changing the current workspace configuration should not modify previously saved experiments.

- pipelineRuns
Every pipeline execution should have its own record.
A run should preserve the configuration used at execution time, even if the user later modifies the experiment.
```json
{
  id: "run_001",

  projectId: "project_001",
  experimentId: "experiment_001",

  status: "completed",

  startedAt: 1734000000000,
  completedAt: 1734000004000,
  durationMs: 4000,

  configSnapshot: {},

  outputRefs: {
    chunkSetIds: ["chunkset_001"]
  },

  metrics: {
    totalChunks: 24,
    processingTimeMs: 4000
  }
}
```
- runEvents
Stores execution logs and intermediate trace events. 
This powers bottom Execution Console.
```json
{
  id: "event_001",

  runId: "run_001",

  stage: "chunking",
  level: "info",

  message: "Generated 24 chunks",

  timestamp: 1734000002000,

  metadata: {
    chunkCount: 24
  }
}
```
We should avoid persisting every individual streamed token as a separate event. Streaming can happen in memory; persistent traces should record meaningful execution events and checkpoints.

4. Evaluations

- evaluationDatasets
A collection of test cases for evaluating RAG configurations.

```json

{
  id: "dataset_001",
  projectId: "project_001",

  name: "Company policy test set",
  description: "Questions about company policies",

  createdAt: 1734000000000
}

```
- evaluationCases

Individual questions and expected outcomes

```json
{
  id: "case_001",

  datasetId: "dataset_001",

  question: "What is the refund period?",

  expectedAnswer: "14 days",

  expectedSourceIds: ["doc_001"],

  order: 0
}
```
- evaluationResults
Stores the result of evaluating a particular case against a particular run.

```json
{
  id: "eval_result_001",

  runId: "run_001",
  datasetId: "dataset_001",
  caseId: "case_001",

  generatedAnswer: "The refund period is 14 days.",

  metrics: {
    faithfulness: 0.95,
    relevance: 0.92,
    answerCorrectness: 0.96
  },

  createdAt: 1734000000000
}
```

### Important Design Decisions

1. Primary keys: 
UUID-based strings IDs

2. Relationships
Store foreign-key IDs

3. Original files
Blob in IndexedDB

4. Extracted text
Separate documentContents record

5. Embeddings
Float32Array

6. Multiple chunking strategies
Separate chunkSets

7. Multiple embedding models
Separate embedding records

8. Experiment history
Immutable configuration snapshots

9. Execution logs
Separate runEvents

10. Database migrations
Dexie versioning

11. Large data
Avoid keeping full records in Zustand

#### Notes:

    A note about vector search: IndexedDB does not provide native vector similarity search. For our initial version, we can load the relevant vectors and calculate cosine similarity in a Web Worker. If the dataset grows significantly, we can investigate a dedicated local vector index.

    Also, browser storage has quotas and may be evicted under storage pressure. We should monitor storage usage, handle quota errors and provide users with an export/backup option. IndexedDB is local persistence, not a guaranteed permanent backup.

