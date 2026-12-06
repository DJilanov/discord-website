import { Temporal } from "@js-temporal/polyfill";

export function regionZone(region: string): string {
  return region === "EU"
    ? "Europe/Berlin"
    : region === "NA"
      ? "America/New_York"
      : "Australia/Sydney";
}

export function localRaidStart(iso: string, region: string): string {
  return Temporal.Instant.from(iso)
    .toZonedDateTimeISO(regionZone(region))
    .toPlainDateTime()
    .toString({ smallestUnit: "minute" });
}

export function nextWeeklyRaidStart(startsAt: string, region: string): string {
  return Temporal.Instant.from(startsAt)
    .toZonedDateTimeISO(regionZone(region))
    .add({ weeks: 1 })
    .toPlainDateTime()
    .toString({ smallestUnit: "minute" });
}
