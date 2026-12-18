# RAG Studio — High-Level Implementation Plan

**Project Type:** Interactive RAG Engineering Platform  
**Primary Execution Mode:** Browser-local  
**Frontend:** React + Vite + JavaScript  
**Initial Hosting:** GitHub Pages  
**Future Execution Modes:** Cloud providers and FastAPI backend

---
```text

rag-studio/
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── features/
│   │   │   ├── ingestion/
│   │   │   ├── chunking/
│   │   │   ├── embeddings/
│   │   │   ├── retrieval/
│   │   │   ├── reranking/
│   │   │   ├── generation/
│   │   │   ├── evaluation/
│   │   │   └── observability/
│   │   ├── services/
│   │   │   ├── pipeline/
│   │   │   ├── providers/
│   │   │   ├── storage/
│   │   │   └── models/
│   │   ├── workers/
│   │   ├── hooks/
│   │   ├── utils/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
│
├── backend/
│   └── app/
│
├── docs/
│   ├── prd.md
│   ├── system-design.md
│   ├── architecture.md
│   ├── implementation-plan.md
│   ├── database-schema.md
│   ├── provider-architecture.md
│   └── api-contracts.md
│
├── README.md
└── .gitignore

```



## 1. Project Vision

RAG Studio is an interactive platform designed to help developers understand, experiment with, and evaluate every stage of a Retrieval-Augmented Generation (RAG) pipeline.

Unlike traditional RAG applications that hide their internal implementation behind a chatbot interface, RAG Studio will expose the entire pipeline.

Users should be able to:

- Upload and inspect documents.
- Experiment with different chunking strategies.
- Select and compare embedding models.
- Understand vector representations and similarity.
- Experiment with vector, keyword, and hybrid retrieval.
- Configure and evaluate reranking.
- Select different LLM providers and models.
- Observe how prompts and retrieved context influence generation.
- Inspect citations, intermediate results, and execution traces.
- Compare different RAG configurations and evaluate their performance.

The platform should function as both a learning environment and an engineering experimentation tool.

## 2. Core Architectural Principles

The implementation will follow these principles:

1. **Local-first:** Initially, document processing, embeddings, retrieval, reranking, and generation should execute locally in the browser wherever supported.
2. **Transparency:** Every important RAG operation should be inspectable.
3. **Provider independence:** Models and providers should be replaceable without rewriting the RAG pipeline.
4. **Modularity:** Each RAG stage should have a separate implementation and responsibility.
5. **Reproducibility:** Users should be able to save configurations and repeat experiments.
6. **Progressive complexity:** Start with a working RAG pipeline and introduce advanced features incrementally.
7. **Extensibility:** Keep the architecture ready for cloud inference and backend execution.

## 3. Technology Stack

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React | User interface |
| Build tool | Vite | Development and production builds |
| Language | JavaScript | Application logic |
| Styling | CSS | UI design |
| PDF extraction | PDF.js | Extract PDF text and page information |
| LLM inference | WebLLM | Browser-local text generation |
| Embeddings | Transformers.js | Browser-local embedding generation |
| Reranking | Transformers.js | Cross-encoder inference where supported |
| Vector operations | JavaScript | Similarity calculations |
| Keyword retrieval | Custom BM25 | Keyword-based search |
| Local persistence | IndexedDB | Documents, chunks, vectors and experiments |
| IndexedDB wrapper | Dexie.js | Database operations |
| Background execution | Web Workers | Heavy computation and model inference |
| Hosting | GitHub Pages | Static frontend hosting |

**Future technologies:**

- FastAPI for backend execution.
- Gemini and OpenAI APIs for hosted inference.
- PostgreSQL + pgvector for server-side persistence.
- Docker for backend deployment.

These are future extensions, not prerequisites for the initial browser-local version.

---

# 4. High-Level Architecture

The initial architecture will be a browser-based application.

### Application architecture

```text
                    RAG STUDIO
                         |
                 React Application
                         |
              Application State Layer
                         |
                  RAG Pipeline
                         |
       +-----------------+-----------------+
       |                 |                 |
   Ingestion          Retrieval         Generation
       |                 |                 |
   PDF.js              Vector Search     WebLLM
   Chunking            BM25              Local LLM
   Embeddings          Hybrid Search
       |                Reranking
       |                 |
       +-----------------+-----------------+
                         |
                 Provider Interfaces
                         |
                  Local Providers
                         |
                 Browser Persistence
                         |
                      IndexedDB
```

### Separation of responsibilities

- **React:** Displays the interface and manages user interactions.
- **Pipeline services:** Execute the individual RAG operations.
- **Provider interfaces:** Abstract embedding, reranking, and generation implementations.
- **Web Workers:** Execute computationally intensive operations without blocking the UI.
- **IndexedDB:** Stores documents, chunks, embeddings, configurations, and experiment history.

The UI should never contain the actual implementation of the retrieval or generation algorithms.

---

# 5. Implementation Phases

## Phase 0 — Project Foundation and Architecture

**Objective:** Establish the repository, frontend environment, and application architecture.

Tasks:

- Create the GitHub repository.
- Configure React + Vite.
- Configure GitHub Pages deployment.
- Establish the folder structure.
- Set up CSS conventions and reusable UI components.
- Define application state management.
- Define provider interfaces.
- Define IndexedDB database structure.
- Create architecture and implementation documentation.

Deliverables:

- Working React application.
- GitHub Pages deployment.
- Initial application layout.
- Documented architecture.

## Phase 1 — Browser Capabilities and Local Model Runtime

**Objective:** Establish the foundation for running AI models locally.

Tasks:

1. Implement WebGPU capability detection.
2. Integrate WebLLM.
3. Implement model selection.
4. Implement model download and initialization progress.
5. Implement model loading, unloading, and switching.
6. Implement streaming text generation.
7. Integrate Transformers.js.
8. Load an initial embedding model.
9. Test model compatibility and browser resource requirements.
10. Implement Web Workers where appropriate.

Initial generation model candidates:

- Llama 3.2 1B
- Qwen 2.5 1.5B
- Gemma 2 2B
- Llama 3.2 3B
- Phi 3.5 Mini

Final model selection will depend on WebLLM compatibility, actual performance, and hardware testing.

Initial embedding model:

- all-MiniLM-L6-v2 (384 dimensions).

Deliverables:

- Working browser-local generation.
- Working browser-local embeddings.
- Model manager interface.
- Model loading and streaming demonstrations.

## Phase 2 — Document Ingestion and Chunking

**Objective:** Build the document ingestion pipeline.

Tasks:

1. Implement PDF upload.
2. Extract text using PDF.js.
3. Preserve page numbers and document metadata.
4. Handle empty, corrupted, and unsupported documents.
5. Implement multiple chunking strategies:
   - Fixed-size chunking.
   - Recursive chunking.
   - Sentence-based chunking.
   - Semantic chunking (later).
6. Configure chunk size and overlap.
7. Display generated chunks.
8. Allow users to inspect and search chunks.
9. Persist documents and chunks in IndexedDB.

Initial defaults:

- Chunk size: 500 tokens.
- Overlap: 75 tokens.
- Minimum chunk size: 30 tokens.

Deliverables:

- Document management interface.
- Ingestion pipeline.
- Chunk inspection interface.
- Configurable chunking engine.

## Phase 3 — Embeddings and Vector Search

**Objective:** Implement semantic retrieval.

Tasks:

1. Integrate the embedding provider abstraction.
2. Generate embeddings for document chunks.
3. Store embeddings in IndexedDB.
4. Implement query embedding generation.
5. Implement cosine similarity.
6. Implement vector search.
7. Expose similarity scores.
8. Display embedding model and dimensions.
9. Allow users to change embedding configurations.
10. Re-embed documents when the embedding model changes.

Deliverables:

- Embedding generation pipeline.
- Vector search implementation.
- Similarity score visualization.
- Embedding inspection interface.

## Phase 4 — Keyword and Hybrid Retrieval

**Objective:** Introduce multiple retrieval strategies.

Tasks:

1. Implement BM25.
2. Implement keyword-based retrieval.
3. Implement vector-only retrieval.
4. Implement hybrid retrieval.
5. Implement Reciprocal Rank Fusion (RRF).
6. Expose retrieval configuration:
   - Top-K.
   - Similarity threshold.
   - Vector and keyword weights where applicable.
   - Fusion parameters.
7. Compare results across retrieval strategies.

Deliverables:

- Vector retrieval.
- BM25 retrieval.
- Hybrid retrieval.
- Retrieval comparison interface.

## Phase 5 — Reranking and Context Construction

**Objective:** Improve retrieval quality and expose the reranking process.

Tasks:

1. Integrate a local cross-encoder reranking model.
2. Implement candidate selection.
3. Calculate reranking scores.
4. Compare original retrieval rankings with reranked results.
5. Configure reranking Top-K.
6. Implement context construction.
7. Configure maximum context length.
8. Display the exact context passed to the LLM.

Deliverables:

- Reranking implementation.
- Before-and-after ranking comparison.
- Context construction module.
- Context inspection interface.

## Phase 6 — Generation and Conversational RAG

**Objective:** Complete the end-to-end RAG pipeline.

Tasks:

1. Implement the generation provider abstraction.
2. Integrate WebLLM.
3. Construct system prompts and user prompts.
4. Pass retrieved context to the generation model.
5. Implement streaming responses.
6. Implement citation generation.
7. Map generated citations to source chunks and pages.
8. Handle insufficient retrieval context.
9. Implement conversation history.
10. Add basic prompt configuration.

Deliverables:

- Working end-to-end RAG pipeline.
- Streaming chat interface.
- Source citations.
- Prompt and context inspection.

## Phase 7 — Observability and Pipeline Visualization

**Objective:** Make every important operation visible.

Tasks:

1. Implement pipeline execution events.
2. Track execution status for each stage.
3. Capture stage-level execution time.
4. Display ingestion progress.
5. Display retrieval results and scores.
6. Display reranking changes.
7. Display generation progress.
8. Track time to first token (TTFT).
9. Track total generation time.
10. Provide a complete execution trace.

Suggested interface sections:

- Overview.
- Documents.
- Chunking.
- Embeddings.
- Retrieval.
- Reranking.
- Context.
- Generation.
- Execution Trace.

Deliverables:

- Pipeline visualization.
- Execution trace.
- Latency information.
- Intermediate result inspection.

## Phase 8 — Evaluation and Experimentation

**Objective:** Help users understand and measure RAG quality.

Tasks:

1. Implement evaluation datasets.
2. Allow users to define questions and expected answers.
3. Allow users to label relevant chunks.
4. Implement retrieval metrics:
   - Precision@K.
   - Recall@K.
   - MRR.
   - NDCG.
5. Implement basic answer evaluation.
6. Introduce faithfulness and relevance evaluation.
7. Save experiment configurations.
8. Compare multiple retrieval configurations.
9. Compare different embedding and generation models.
10. Display evaluation results.

Deliverables:

- Evaluation interface.
- Experiment management.
- Retrieval metrics.
- Model and configuration comparisons.

## Phase 9 — Provider Expansion

**Objective:** Introduce cloud providers without changing the core pipeline.

Tasks:

1. Implement Gemini generation provider.
2. Implement OpenAI generation provider.
3. Implement hosted embedding providers.
4. Implement provider selection.
5. Add API key configuration through secure backend integration when available.
6. Track model-specific latency and token usage.
7. Compare local and hosted inference.

Important:

Browser-local models and cloud models must be clearly distinguished. Cloud API keys should not be embedded in a publicly deployed frontend. Hosted inference requiring secrets should use a backend or secure proxy.

Deliverables:

- Multiple generation providers.
- Multiple embedding providers.
- Local versus cloud comparison.

## Phase 10 — Backend Execution and Production Readiness

**Objective:** Extend the application beyond browser-local execution.

Tasks:

1. Introduce FastAPI backend.
2. Move heavy ingestion operations to the backend when appropriate.
3. Introduce PostgreSQL + pgvector.
4. Implement server-side document storage.
5. Introduce background ingestion jobs.
6. Implement API communication.
7. Support local and backend execution modes.
8. Introduce authentication if required.
9. Add production logging and monitoring.
10. Deploy the backend independently.

Deliverables:

- Optional backend execution.
- Persistent server-side storage.
- Production deployment architecture.
- Support for larger workloads.

---

# 6. Proposed Repository Structure

```text
rag-studio/
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── features/
│   │   │   ├── ingestion/
│   │   │   ├── chunking/
│   │   │   ├── embeddings/
│   │   │   ├── retrieval/
│   │   │   ├── reranking/
│   │   │   ├── generation/
│   │   │   ├── evaluation/
│   │   │   └── observability/
│   │   ├── services/
│   │   │   ├── pipeline/
│   │   │   ├── providers/
│   │   │   ├── storage/
│   │   │   └── models/
│   │   ├── workers/
│   │   ├── hooks/
│   │   ├── utils/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
│
├── backend/
│   └── app/
│
├── docs/
│   ├── prd.md
│   ├── system-design.md
│   ├── architecture.md
│   ├── implementation-plan.md
│   ├── database-schema.md
│   ├── provider-architecture.md
│   └── api-contracts.md
│
├── README.md
└── .gitignore
```

The backend directory can remain a placeholder until backend execution becomes part of the project.

---

# 7. Important Engineering Decisions

### A. Provider abstraction

Each AI capability should have a defined interface.

For example:

- EmbeddingProvider
- GenerationProvider
- RerankingProvider

Implementations can be changed independently.

### B. Model management

Model management should be centralized.

It should handle:

- Model compatibility.
- Model loading.
- Download progress.
- Model caching.
- Model unloading.
- Runtime errors.
- Resource limitations.

### C. Storage strategy

Use IndexedDB for structured application data and document/chunk persistence.

Use browser-managed caching for model assets through the model runtime.

Keep document metadata, chunks, embeddings, and experiment records logically separated.

### D. Execution isolation

Heavy computation should not block the React interface.

Use Web Workers for model inference and expensive processing where supported.

### E. Reproducibility

Every experiment should capture:

- Embedding model and version.
- Chunking strategy and parameters.
- Retrieval strategy and configuration.
- Reranker model.
- Generation model.
- Prompt configuration.
- Relevant pipeline execution metrics.

### F. Model compatibility

Do not assume all models are interchangeable.

Verify:

- Model format and runtime compatibility.
- Embedding dimensions.
- Tokenizer compatibility.
- Context window.
- Hardware requirements.
- Inference performance.

Changing embedding models requires regenerating stored vectors.

---

# 8. MVP Scope and Priorities

We should not implement all ten phases before having a working application.

The first meaningful MVP should cover:

1. React application and GitHub Pages deployment.
2. WebGPU capability detection.
3. Local model loading using WebLLM.
4. PDF ingestion.
5. Configurable chunking.
6. Local embeddings.
7. Vector retrieval.
8. BM25 and hybrid retrieval.
9. Local reranking.
10. RAG generation with citations.
11. Pipeline execution trace.

Evaluation and cloud providers can follow once the end-to-end pipeline works.

## 9. Definition of MVP Success

RAG Studio's first major milestone is successful when a user can:

1. Open the application through GitHub Pages.
2. Check browser-local execution compatibility.
3. Upload a PDF.
4. Inspect extracted text and generated chunks.
5. Generate embeddings locally.
6. Change retrieval configurations.
7. Compare vector, keyword, and hybrid search.
8. Inspect reranking results.
9. Select and load a local LLM.
10. Ask questions about the uploaded document.
11. Receive a streaming answer with citations.
12. Inspect the exact context and pipeline execution trace.

The application should work without requiring the user to install Python, Docker, or run a local server for its browser-local mode.

---

# 10. Development Strategy

We will follow an incremental engineering workflow:

1. Understand the requirement for each module.
2. Finalize its design and interfaces.
3. Implement the smallest working version.
4. Write tests for the underlying logic.
5. Integrate it into the application.
6. Build an interactive visualization.
7. Verify performance and correctness.
8. Document important engineering decisions.

We will prioritize working functionality over premature optimization.

# 11. Web-search 
For web search, we could later integrate providers such as Tavily, Brave Search or Exa.
Also, browsers have cross-origin restrictions (CORS). We cannot reliably fetch arbitrary websites directly from frontend JavaScript. A search provider or backend proxy will be needed for reliable web retrieval.

**Final product direction:**

RAG Studio should allow users to understand not only what answer a RAG system generates, but also why it generated that answer, which information it retrieved, which models it used, and how different pipeline configurations affect the result.

That is the primary differentiator of the project.



