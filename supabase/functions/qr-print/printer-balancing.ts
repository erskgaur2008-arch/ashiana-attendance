export type PrinterHealth = { printer_name: string; state: string; queue_length?: number | null };

export function choosePrinterForJob(args: {
  pool: unknown[];
  installed: string[];
  primary: string | null | undefined;
  autoBalance: boolean;
  healthRows?: PrinterHealth[];
  healthAvailable?: boolean;
}): string | null {
  const validPool = [...new Set(args.pool.filter((name): name is string =>
    typeof name === "string" && args.installed.includes(name)))];
  if (!validPool.length) return null;

  if (args.autoBalance && validPool.length > 1 && args.healthAvailable) {
    const healthy = (args.healthRows || [])
      .filter((row) => validPool.includes(row.printer_name) && ["READY", "PRINTING"].includes(row.state))
      .sort((a, b) => (Number(a.queue_length) || 0) - (Number(b.queue_length) || 0)
        || a.printer_name.localeCompare(b.printer_name));
    return healthy[0]?.printer_name || null;
  }

  if (args.primary && validPool.includes(args.primary)) return args.primary;
  return validPool[0];
}
