import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { StationReportRow } from "../src/public-report.ts";

type ReviewRow = Pick<StationReportRow,
  "report_type" | "station_name" | "station_code" | "suggested_code" | "lines" |
  "operator" | "city" | "country" | "status"
> & { device_id?: string | null };

const serviceRoot = fileURLToPath(new URL("../", import.meta.url));
const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const query = `
  SELECT report_type, station_name, station_code, suggested_code, lines,
         operator, city, country, device_id, status
  FROM station_reports
  WHERE status != 'rejected' AND (NULLIF(station_code, '') IS NOT NULL OR NULLIF(suggested_code, '') IS NOT NULL)
  ORDER BY created_at DESC, id DESC
`;

export function reviewRows(rows: ReviewRow[], secret: Buffer) {
  return rows.map((row) => {
    const installation = row.device_id?.toLowerCase() ?? "";
    const dataSource = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(installation)
      ? `reporter-v1-${createHmac("sha256", secret)
          .update("cardbal-station-reporter-v1\0")
          .update(installation)
          .digest("hex")
          .slice(0, 32)}`
      : "cardbal-report-legacy";
    return {
      data_source: dataSource,
      report_type: row.report_type,
      station_name: row.station_name,
      station_code: row.station_code,
      suggested_code: row.suggested_code,
      lines: row.lines,
      operator: row.operator,
      city: row.city,
      country: row.country,
      status: row.status,
    };
  });
}

if (import.meta.main) {
  try {
    const key = process.env.CARDBAL_REPORT_REVIEW_KEY ?? "";
    if (!/^[a-f0-9]{64}$/i.test(key)) {
      throw new Error("Set CARDBAL_REPORT_REVIEW_KEY to a persistent 32-byte hex secret.");
    }
    let batches;
    try {
      const env = { ...process.env };
      delete env.CARDBAL_REPORT_REVIEW_KEY;
      const response = execFileSync(process.execPath, [
        wrangler, "d1", "execute", "cardbal-station-reports", "--remote",
        "--config", "wrangler.backend.jsonc", "--command", query, "--json",
      ], { cwd: serviceRoot, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024 });
      batches = JSON.parse(response);
      if (!Array.isArray(batches) || batches.length !== 1 || !batches[0].success || !Array.isArray(batches[0].results)) {
        throw new Error("Invalid query response");
      }
    } catch {
      throw new Error("Could not read the report database. Check Cloudflare credentials and D1 access.");
    }
    const reports = reviewRows(batches[0].results, Buffer.from(key, "hex"));
    process.stdout.write(`${JSON.stringify(reports, null, 2)}\n`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not export station reports.");
    process.exitCode = 1;
  }
}
