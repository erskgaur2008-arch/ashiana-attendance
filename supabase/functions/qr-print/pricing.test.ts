import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { calculateExtraServicePricing, countDocumentPages } from "./pricing.ts";

Deno.test("PDF page count is derived from the uploaded PDF bytes", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  pdf.addPage();
  pdf.addPage();
  const bytes = new Uint8Array(await pdf.save());
  const pages = await countDocumentPages("application/pdf", bytes);
  if (pages !== 3) throw new Error("Expected 3 PDF pages, got " + pages);
});

Deno.test("image uploads count as one page", async () => {
  const pages = await countDocumentPages("image/jpeg", new Uint8Array([1]));
  if (pages !== 1) throw new Error("Expected one image page.");
});

Deno.test("PAGE, COPY and ORDER services use server-derived quantities", () => {
  const result = calculateExtraServicePricing([
    { service_key: "LAMINATION", label: "Lamination", price_paise: 500, price_unit: "PAGE" },
    { service_key: "BINDING", label: "Binding", price_paise: 1000, price_unit: "ORDER" },
    { service_key: "STAPLING", label: "Stapling", price_paise: 200, price_unit: "COPY" },
  ], 2, 3);
  if (result.services[0].quantity !== 6) throw new Error("PAGE quantity must be pages × copies.");
  if (result.services[1].quantity !== 1) throw new Error("ORDER quantity must be one.");
  if (result.services[2].quantity !== 2) throw new Error("COPY quantity must equal copies.");
  if (result.subtotal_paise !== 4400) throw new Error("Unexpected authoritative service total: " + result.subtotal_paise);
});

Deno.test("unsafe prices are rejected", () => {
  let rejected = false;
  try {
    calculateExtraServicePricing([{ service_key: "X", label: "X", price_paise: Number.MAX_SAFE_INTEGER, price_unit: "COPY" }], 200, 1);
  } catch { rejected = true; }
  if (!rejected) throw new Error("Unsafe price total was accepted.");
});
