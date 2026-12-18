import { conventionTime } from "@/lib/convention";
import type { EventSettings } from "@/lib/event";
import { formatEventDates } from "@/lib/format";

export type TicketData = {
  token: string;
  registration: { full_name: string; registration_number: string; status: string; registered_at?: string; parish_name?: string | null; event_days?: string[]; accepted_rules_version?: number; accepted_rules?: Array<{ text?: string }> };
  event: Partial<EventSettings> | null;
};

export async function createPassPdf(data: TicketData, qr: string) {
  const event = data.event ?? {};
  const sortedEventDays = [...(data.registration.event_days ?? [])].sort();
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a5" });
  const width = doc.internal.pageSize.getWidth();
  doc.setFillColor(248, 246, 241); doc.rect(0, 0, width, 210, "F");
  doc.setDrawColor(185, 146, 86); doc.setLineWidth(.45); doc.rect(8, 8, width - 16, 194);
  doc.setTextColor(23, 42, 67); doc.setFont("times", "bold"); doc.setFontSize(12);
  doc.text((event.church_name || "Our Lady of Visitation Church").toUpperCase(), width / 2, 22, { align: "center" });
  doc.setDrawColor(185, 146, 86); doc.line(24, 29, width - 24, 29);
  doc.setFont("times", "normal"); doc.setFontSize(20); doc.text(event.event_name || "Special Spiritual Gathering", width / 2, 42, { align: "center", maxWidth: width - 30 });
  doc.setTextColor(115, 124, 135); doc.setFont("helvetica", "normal"); doc.setFontSize(9);
  doc.text(`${formatEventDates(event.start_date, event.end_date)} · ${conventionTime}`, width / 2, 51, { align: "center" });
  const name = data.registration.full_name.replace(/\s+/g, " ").trim();
  const textWidth = width - 30;
  // jsPDF font sizes and line heights are in points. The page uses millimetres.
  const textHeight = (lines: string[]) =>
    (doc.getFontSize() + (lines.length - 1) * doc.getLineHeight()) / doc.internal.scaleFactor;
  doc.setTextColor(32, 43, 58); doc.setFont("times", "bold"); doc.setFontSize(15);
  if (doc.splitTextToSize(name, textWidth).length > 2) doc.setFontSize(11);
  const nameLines = doc.splitTextToSize(name, textWidth) as string[];
  doc.text(nameLines, width / 2, 63, { align: "center" });
  const idY = 63 + textHeight(nameLines) + 2;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(105, 116, 131);
  doc.text(`Registration ID  ${data.registration.registration_number}`, width / 2, idY, { align: "center" });
  const parish = `Parish  ${data.registration.parish_name || "—"}`.replace(/\s+/g, " ");
  if (doc.getTextWidth(parish) > textWidth) doc.setFontSize(8);
  const parishLines = doc.splitTextToSize(parish, textWidth) as string[];
  doc.text(parishLines, width / 2, idY + 5, { align: "center" });

  // Leave room for the status and instructions below even at the longest valid name.
  const qrY = idY + 5 + textHeight(parishLines) + 3;
  const qrSize = Math.min(58, 161 - qrY);
  const qrBottom = qrY + qrSize;
  doc.addImage(qr, "PNG", (width - qrSize) / 2, qrY, qrSize, qrSize);
  doc.setTextColor(33, 128, 94); doc.setFont("helvetica", "bold"); doc.setFontSize(9);
  doc.text(`REGISTRATION ${data.registration.status.toUpperCase()}`, width / 2, qrBottom + 6, { align: "center" });
  doc.setTextColor(105, 116, 131); doc.setFont("helvetica", "normal"); doc.setFontSize(8);
  const selectedDates = sortedEventDays.map((date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`)));
  doc.text(`Selected dates: ${selectedDates.join(", ") || "—"}`, width / 2, qrBottom + 14, { align: "center", maxWidth: textWidth });
  doc.text("Present this QR pass at the entry. Follow the exit and re-entry policy.", width / 2, qrBottom + 23, { align: "center", maxWidth: textWidth });
  doc.text("Keep your pass private. One QR is valid on selected dates only.", width / 2, qrBottom + 32, { align: "center", maxWidth: textWidth });
  const rules = (data.registration.accepted_rules ?? []).map((rule) => rule.text).filter((rule): rule is string => Boolean(rule));
  doc.addPage("a5", "portrait");
  doc.setFillColor(248, 246, 241); doc.rect(0, 0, width, 210, "F");
  doc.setDrawColor(185, 146, 86); doc.setLineWidth(.45); doc.rect(8, 8, width - 16, 194);
  doc.setTextColor(23, 42, 67); doc.setFont("times", "bold"); doc.setFontSize(18); doc.text("Guidelines for attendees", 15, 25);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(105, 116, 131);
  const guestLines = doc.splitTextToSize(`${name} · ${data.registration.registration_number}`, textWidth) as string[];
  doc.text(guestLines, 15, 33);
  const versionY = 33 + textHeight(guestLines) + 3;
  doc.text(`Rules version ${data.registration.accepted_rules_version ?? "—"}`, 15, versionY);
  let y = versionY + 12;
  for (const [index, rule] of rules.entries()) {
    const lines = doc.splitTextToSize(`${index + 1}. ${rule}`, width - 34) as string[];
    if (y + lines.length * 4.5 + 3 > 192) { doc.addPage("a5", "portrait"); doc.setFillColor(248, 246, 241); doc.rect(0, 0, width, 210, "F"); doc.setDrawColor(185, 146, 86); doc.rect(8, 8, width - 16, 194); y = 22; }
    doc.setTextColor(32, 43, 58); doc.setFontSize(9); doc.text(lines, 15, y); y += lines.length * 4.5 + 3;
  }
  return doc;
}
