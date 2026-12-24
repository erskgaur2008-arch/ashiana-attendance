import { choosePrinterForJob } from "./printer-balancing.ts";

const installed = ["BW-A", "BW-B", "COLOUR-A"];

Deno.test("load balancing chooses the ready printer with the shortest queue", () => {
  const chosen = choosePrinterForJob({
    pool: ["BW-A", "BW-B"], installed, primary: "BW-A", autoBalance: true, healthAvailable: true,
    healthRows: [
      { printer_name: "BW-A", state: "READY", queue_length: 8 },
      { printer_name: "BW-B", state: "PRINTING", queue_length: 2 },
    ],
  });
  if (chosen !== "BW-B") throw new Error("Expected the shorter healthy queue.");
});

Deno.test("offline and error printers are excluded", () => {
  const chosen = choosePrinterForJob({
    pool: ["BW-A", "BW-B"], installed, primary: "BW-A", autoBalance: true, healthAvailable: true,
    healthRows: [
      { printer_name: "BW-A", state: "OFFLINE", queue_length: 0 },
      { printer_name: "BW-B", state: "ERROR", queue_length: 0 },
    ],
  });
  if (chosen !== null) throw new Error("Should not dispatch when every printer is unhealthy.");
});

Deno.test("unknown telemetry is not considered healthy", () => {
  const chosen = choosePrinterForJob({
    pool: ["BW-A", "BW-B"], installed, primary: "BW-A", autoBalance: true, healthAvailable: true,
    healthRows: [{ printer_name: "BW-A", state: "UNKNOWN", queue_length: 0 }],
  });
  if (chosen !== null) throw new Error("Unknown printer status must not be treated as healthy.");
});

Deno.test("single-printer mode preserves the explicitly selected primary", () => {
  const chosen = choosePrinterForJob({
    pool: ["BW-A", "BW-B"], installed, primary: "BW-B", autoBalance: false, healthAvailable: false,
  });
  if (chosen !== "BW-B") throw new Error("Expected the selected primary printer.");
});

Deno.test("missing telemetry safely falls back to the primary printer", () => {
  const chosen = choosePrinterForJob({
    pool: ["BW-A", "BW-B"], installed, primary: "BW-A", autoBalance: true, healthAvailable: false,
  });
  if (chosen !== "BW-A") throw new Error("Expected compatibility fallback to the configured primary.");
});
