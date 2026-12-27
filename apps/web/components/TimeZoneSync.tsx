"use client";

import { useEffect } from "react";

import { setTimeZoneAction } from "@/app/actions/account";

/**
 * Tell the server what time zone his browser is in, when it differs from what
 * is stored. Renders nothing.
 *
 * Only ever on his own page, never on an ally's: an ally abroad reading the
 * record must not move the clock it was kept by.
 */
export function TimeZoneSync({ stored }: { stored: string | null }) {
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && zone !== stored) void setTimeZoneAction(zone).catch(() => {});
  }, [stored]);

  return null;
}
