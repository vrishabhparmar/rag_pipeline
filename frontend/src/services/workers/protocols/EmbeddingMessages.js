/** Shared message type definitions/constants. */


export const EMBEDDING_WORKER_MESSAGES = {
    INITIALIZE: "INITIALIZE",
    EMBED: "EMBED",
    DISPOSE: "DISPOSE",
    PROGRESS: "PROGRESS",
    SUCCESS: "SUCCESS",
    ERROR: "ERROR",
};

export function createWorkerMessage(type, requestId, payload = {}) {
    return {
        type,
        requestId,
        payload,
    };
}

export function createSuccessMessage(requestId, payload = {}) {
    return createWorkerMessage(
        EMBEDDING_WORKER_MESSAGES.SUCCESS,
        requestId,
        payload
    );
}

export function createErrorMessage(requestId, error) {
    return createWorkerMessage(
        EMBEDDING_WORKER_MESSAGES.ERROR,
        requestId,
        {
            message: error instanceof Error
                ? error.message
                : String(error),
        }
    );
}

export function createProgressMessage(requestId, payload) {
    return createWorkerMessage(
        EMBEDDING_WORKER_MESSAGES.PROGRESS,
        requestId,
        payload
    );
}


