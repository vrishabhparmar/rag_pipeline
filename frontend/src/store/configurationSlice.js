/**
{
  chunking: {
    strategy: "recursive",
    chunkSize: 512,
    chunkOverlap: 50
  },

  embeddings: {
    provider: "transformers",
    model: "all-MiniLM-L6-v2"
  },

  retrieval: {
    strategy: "vector",
    topK: 5,
    similarityThreshold: 0.5
  },

  reranking: {
    enabled: false,
    model: null,
    topN: 3
  },

  generation: {
    provider: "webllm",
    model: null,
    temperature: 0.7
  }
}
 * 
 * 
 */