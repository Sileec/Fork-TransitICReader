import assert from "node:assert/strict";
import test from "node:test";
import { reviewRows } from "../scripts/export-review.ts";

const key = Buffer.from("9a".repeat(32), "hex");
const first = "4fb685eb-8c0f-4d3d-b2d5-e4748e984ab1";
const second = "452f1cc3-489c-4ce6-ba98-d24270df53d2";

test("each installation receives a stable alias and the export omits private fields", () => {
  const report = {
    report_type: "missing", station_name: "Station A", station_code: "0010",
    suggested_code: null, lines: null, operator: null, city: null, country: null, status: "pending",
  };
  const submitted = [
    { ...report, device_id: first, id: "private", notes: "private", card_id_hash: "private" },
    { ...report, device_id: first.toUpperCase(), station_code: "0011", station_name: "Station B" },
    { ...report, device_id: second },
    { ...report, station_code: "0012", station_name: "Station C" },
  ];
  const rows = reviewRows(submitted, key);

  assert.match(rows[0].data_source, /^reporter-v1-[0-9a-f]{32}$/);
  assert.equal(rows[0].data_source, rows[1].data_source);
  assert.notEqual(rows[0].data_source, rows[2].data_source);
  assert.equal(rows[3].data_source, "cardbal-report-legacy");
  assert.equal(rows[0].station_code, "0010");
  assert.doesNotMatch(JSON.stringify(rows), /private|device_id|4fb685eb/);
});
