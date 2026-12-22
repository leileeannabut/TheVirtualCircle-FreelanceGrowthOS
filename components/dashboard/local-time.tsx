"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};
const format = (iso: string, timeZone?: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" }).format(new Date(iso));

/** A moment in the reader's own time zone (UTC until the page is running in the browser). */
export function LocalTime({ iso }: { iso: string }) {
  const text = useSyncExternalStore(never, () => format(iso), () => format(iso, "UTC"));
  return <time dateTime={iso} className="shrink-0 font-medium">{text}</time>;
}
