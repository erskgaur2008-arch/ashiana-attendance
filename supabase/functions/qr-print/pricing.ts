import { PDFDocument } from "npm:pdf-lib@1.17.1";

export type ConfiguredExtraService = {
  service_key: string;
  label: string;
  price_paise: number | string;
  price_unit: "ORDER" | "COPY" | "PAGE";
};

export async function countDocumentPages(mimeType: string, bytes: Uint8Array): Promise<number> {
  if (mimeType === "application/pdf") {
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
    const pages = pdf.getPageCount();
    if (!Number.isSafeInteger(pages) || pages < 1 || pages > 2000) {
      throw new Error("PDF page count is outside the supported range (1–2000).");
    }
    return pages;
  }
  if (mimeType.startsWith("image/")) return 1;
  throw new Error("Page-based pricing is supported only for PDF and image uploads.");
}

export function calculateExtraServicePricing(
  configured: ConfiguredExtraService[],
  copies: number,
  pageCount: number,
): { services: Array<ConfiguredExtraService & { price_paise: number; quantity: number; total_paise: number }>; subtotal_paise: number } {
  if (!Number.isSafeInteger(copies) || copies < 1 || copies > 200) throw new Error("Invalid copy count.");
  if (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 2000) throw new Error("Invalid page count.");
  let subtotal = 0;
  const services = configured.map((service) => {
    const unit = service.price_unit;
    if (!["ORDER", "COPY", "PAGE"].includes(unit)) throw new Error("Unsupported extra-service pricing unit.");
    const price = Number(service.price_paise);
    if (!Number.isSafeInteger(price) || price < 0) throw new Error("Invalid configured extra-service price.");
    const quantity = unit === "ORDER" ? 1 : unit === "COPY" ? copies : pageCount * copies;
    const amount = price * quantity;
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Configured extra-service total is too large.");
    subtotal += amount;
    if (!Number.isSafeInteger(subtotal)) throw new Error("Configured extra-service total is too large.");
    return { ...service, price_paise: price, quantity, total_paise: amount };
  });
  return { services, subtotal_paise: subtotal };
}
