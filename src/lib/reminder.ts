// "Remind me to do my homework": one calendar event with the homework in it and
// a link back. No account and no notifications service; the calendar people
// already use does the reminding.
//
// SHARED FILE — keep byte-identical with mobile/src/lib/reminder.ts
// (enforced by `npm run check-drift`).

import type { Situation } from "./share";

export interface Reminder {
  title: string;
  details: string;
  /** Local start and end, "YYYYMMDDTHHMMSS" (no zone: it fires at that hour wherever they are). */
  start: string;
  end: string;
  googleUrl: string;
  ics: string;
}

const REMIND_HOUR = 18;
const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

const icsText = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** RFC 5545: lines over 75 bytes continue on the next one after a space. */
const fold = (line: string): string => {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const cp = ch.codePointAt(0) ?? 0;
    const size = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes + size > 73) { out.push(cur); cur = " "; bytes = 1; }
    cur += ch;
    bytes += size;
  }
  out.push(cur);
  return out.join("\r\n");
};

/** Link in the event. The homework itself stays in the calendar, never in the address. */
export const comeBackPath = (situation: Situation | null): string => `/?back=${situation?.slug ?? "1"}`;

export const buildReminder = (i: {
  homework: string;
  situation: Situation | null;
  siteUrl: string;
  now: Date;
}): Reminder => {
  const at = new Date(i.now.getFullYear(), i.now.getMonth(), i.now.getDate() + 1, REMIND_HOUR, 0, 0);
  const start = stamp(at);
  const end = stamp(new Date(at.getTime() + 15 * 60_000));
  const title = i.situation ? `Homework: ${i.situation.title.toLowerCase()}` : "Homework from Social Gyms";
  const link = `${i.siteUrl.replace(/\/+$/, "")}${comeBackPath(i.situation)}`;
  const details = `${i.homework}\n\nDid you try it? ${link}`;
  const q = [
    ["action", "TEMPLATE"],
    ["text", title],
    ["details", details],
    ["dates", `${start}/${end}`],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Social Gyms//Homework//EN",
    "BEGIN:VEVENT",
    `UID:${i.now.getTime()}@socialgyms`,
    `DTSTAMP:${i.now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "")}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(details)}`,
    `URL:${link}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:PT0M",
    `DESCRIPTION:${icsText(title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
  return { title, details, start, end, googleUrl: `https://calendar.google.com/calendar/render?${q}`, ics };
};
