/**
 * PDF.js uses a Web Worker internally to perform PDF parsing without blocking the main UI thread.
 * This allows Vite to resolve and bundle the worker correctly.
 * 
 */

import * as pdfjsLib from "pdfjs-dist";
import { normalizePageText } from "../utils/normalizePageText";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

function reconstructPageText(items) {
    return items
        .filter(item => typeof item.str === "string")
        .map(item => {
            const text = item.str;

            // PDF.js indicates when a text item ends a line.
            return item.hasEOL ? `${text}\n` : text;
        })
        .join(" ");
}

export class PDFParser {
    async parse(file, { onProgress } = {}) {
        if (!(file instanceof File)) {
            throw new Error("A valid PDF file is required.");
        }

        let loadingTask;

        try {
            const data = await file.arrayBuffer();

            loadingTask = pdfjsLib.getDocument({ data });

            const pdf = await loadingTask.promise;

            const pages = [];
            let fullText = "";

            const metadataResult = await pdf.getMetadata();

            for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
                const page = await pdf.getPage(pageNumber);
                const textContent = await page.getTextContent();

                // const pageText = textContent.items
                //     .filter(item => typeof item.str === "string")
                //     .map(item => item.str)
                //     .join(" ");

                const rawText = reconstructPageText(textContent.items);
                const normalizedText = normalizePageText(rawText);

                pages.push({
                    pageNumber,
                    text: normalizedText
                });

                fullText += pages
                    .map(page => page.text)
                    .join("\n\n");

                onProgress?.({
                    currentPage: pageNumber,
                    totalPages: pdf.numPages,
                    percentage: Math.round(
                        (pageNumber / pdf.numPages) * 100
                    )
                });

                page.cleanup();
            }

            if (!fullText.trim()) {
                throw new Error(
                    "No extractable text was found. This may be a scanned PDF."
                );
            }

            const info = metadataResult.info;

            return {
                fileName: file.name,
                pageCount: pdf.numPages,

                metadata: {
                    title: info.Title || file.name,
                    author: info.Author || null,
                    subject: info.Subject || null,
                    creator: info.Creator || null,
                    producer: info.Producer || null,
                    creationDate: info.CreationDate || null,
                    modificationDate: info.ModDate || null
                },

                pages,
                fullText: fullText.trim(),

                statistics: {
                    characterCount: fullText.trim().length,
                    pageCount: pdf.numPages
                }
            };

        } catch (error) {
            throw new Error(`PDF extraction failed: ${error.message}`);
        } finally {
            await loadingTask?.destroy();
        }
    }
}
