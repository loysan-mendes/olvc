import QRCode from "qrcode";
import { expect, it } from "vitest";
import { createPassPdf } from "../src/lib/pass-pdf";
import { defaultConventionGuidelines } from "../src/lib/convention";

// jsPDF uses relative text movements in points, measured up from the page bottom.
function textBlocks(pdf: string) {
  return Array.from(pdf.matchAll(/BT\n([^]*?)\nET/g), ([, block]) => {
    const offsets = Array.from(block.matchAll(/ (-?[\d.]+) Td/g), match => Number(match[1]));
    return { block, first: offsets[0], last: offsets.reduce((sum, value) => sum + value, 0) };
  });
}

it.each([
  "Mary Elizabeth Fernandes D'Souza Valanmanal Rodrigues",
  "Mary " + "W".repeat(115),
])("keeps a long guest name clear of the ID and guidelines (%s)", async full_name => {
  const qr = await QRCode.toDataURL("test-pass");
  const doc = await createPassPdf({
    token: "test-pass", event: { event_name: "Grace Anointing Bible Convention 2027" },
    registration: {
      full_name, registration_number: "OLVC-2027-000042", status: "confirmed", parish_name: "W".repeat(120),
      accepted_rules_version: 2, accepted_rules: defaultConventionGuidelines.map(text => ({ text })),
    },
  }, qr);
  expect(doc.getNumberOfPages()).toBe(2);
  const blocks = textBlocks(doc.output());
  const names = blocks.filter(item => item.block.includes("(Mary"));
  const id = blocks.find(item => item.block.includes("(Registration ID"));
  const rules = blocks.find(item => item.block.includes("(Rules version"));
  expect(names).toHaveLength(2);
  expect(names[0].last).toBeLessThan(names[0].first);
  expect(names[0].last - id!.first).toBeGreaterThan(12);
  expect(names[1].last - rules!.first).toBeGreaterThan(12);
});
