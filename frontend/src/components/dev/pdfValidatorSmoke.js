import { PDFValidator } from "../../services/ingestion/validators/PDFValidator";

export function pdfValidatorSmokeTest() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";

    input.onchange = async () => {
        const file = input.files?.[0];

        try {
            const result = await PDFValidator.validate(file);
            console.log("Validation successful:", result);
        } catch (error) {
            console.error("Validation failed:", error.message, error.code);
        }
    };

    input.click();
}


