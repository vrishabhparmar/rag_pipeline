## Provider Interface

### Objective 
Design a provider architecture that allows RAG Studio to work with different AI models and services without tightly coupling the application to any particular vendor or library.

This is one of the most important architectural decisions in RAG Studio.

Remember our initial decision: we want to start with browser-local execution using WebLLM and Transformers.js, but we don't want to restrict the application to those technologies forever.

##### Future scope
- WebLLM for local LLM inference.
- OpenAI, Gemini and Anthropic for hosted LLM inference.
- Transformers.js for local embeddings.
- OpenAI and Cohere for hosted embeddings.
- Different vector search implementations.
- Different reranking providers.

Provider category	Responsibility	                    Initial implementation
LLM	                Generate answers	                WebLLM
Embedding	        Convert text into vectors	        Transformers.js
Reranking	        Reorder retrieved documents	        Transformers.js
Retrieval	        Search relevant chunks	            Local vector/keyword search
Document parser	    Extract text from documents	        Browser-compatible parsers
Web search	        Retrieve external information	    Future search API integration

#### How the application select provider?
Suppose the user opens the Generation configuration panel and selects WebLLM. The application should not need to know how to construct a WebLLM engine.

Intead, 
```text
User selects WebLLM (From UI)
     -> Provider Factory (Resolves the requested provider)
         -> WebLLMProvider (Creates and manages the WebLLM engine)
             -> LLM Provider Interface (Exposes the common generate/stream contract)
```

#### Important architectural considerations
1. Provider capabilities

Not every provider supports the same features.

```text
For example:
Capability	        WebLLM	                    Hosted LLM
Streaming	        Yes	                        Depends on API
Tool calling	    Model-dependent	            Provider/model-dependent
Usage statistics	Implementation-dependent    API-dependent
Local execution	    Yes	                        No
```
We should expose provider capabilities through metadata instead of assuming every provider supports everything.

2. Model lifecycle

Loading a model can take considerable time and memory.

Provider manager should support:

- Uninitialized.
- Loading.
- Ready.
- Failed.
- Disposed.

