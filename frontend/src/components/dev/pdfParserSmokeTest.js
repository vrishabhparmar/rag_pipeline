import { PDFParser } from "../../services/ingestion/parser/PdfParser";

export function pdfParserSmokeTest() {

    const parser = new PDFParser();

    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf";

    input.onchange = async () => {
        const file = input.files?.[0];

        if (!file) return;

        try {
            const result = await parser.parse(file, {
                onProgress: (progress) => {
                    console.log("Extraction progress:", progress);
                }
            });

            console.log("Extraction result:", result);
            console.log("Page count:", result.pageCount);
            console.log("Metadata:", result.metadata);
            console.log("Extracted text:", result.fullText);

        } catch (error) {
            console.error(error);
        }
    };

    input.click();
}