# State Management

## Data Flow:

1. User Changes the chunk size 
2. Zustand updates the chunking configuration 
3. The execution service reads the current configuration and document reference 
4. Web worker processes the document (Chunking runs outside the main thread)
5. Worker returns the result (Results are saved in the IndexedDB, and Zustand receives the execution status andresult reference)
6. React updates the interface (The workspace displays the generated chunks, and the Inspector shows their details.)

The processing should go through services and workers. Zustand coordinates the UI state, while IndexedDB stores theactual data.

## Things to consider

#### State management (Zustand)
1. Active pipeline stage
2. Chunk size and overlap
3. Execution progress

#### Data storage (IndexedDB)
1. Document Metadata
2. Original document contents
3. Generated chunks
4. Embedding vectors
5. Full execution trace

#### Provider/runtime layer
1. Loaded WebLLm model instance

#### React local state
1. Open modal state

