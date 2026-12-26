import { normalizePageText } from "../../services/ingestion/utils/normalizePageText";

export function normalizeTest() {
    const input = `
        This    is     a test.

        This is another paragraph.


        This contains    extra spaces.
    `;

    console.log(normalizePageText(input));
}