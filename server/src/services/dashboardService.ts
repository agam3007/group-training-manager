/**
 * Dashboard Merging Service (F0.1 — Postgres)
 * Handles combining CalendarEvents with EventOverrides and calculating athlete risk status
 */

import type { CalendarEvent, EventOverride, AthleteCheckInStatus, TodayTimeline, DashboardStats } from "@shared/types";
import { listDocs } from "../db";
import { getRedListAthletes } from "./attendanceService";
import { getOccurrences, occurrenceToEvent } from "./occurrenceService";

/**
 * Merges calendar events with their overrides for a specific date
 * Priority: EventOverride > CalendarEvent (overrides take precedence)
 */
export function mergeEventsWithOverrides(
  events: CalendarEvent[],
  overrides: EventOverride[],
  targetDate: Date
): (CalendarEvent & { isOverridden?: boolean })[] {
  const dayStart = new Date(targetDate);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(targetDate);
  dayEnd.setHours(23, 59, 59, 999);

  // Filter events for the target date
  const todayEvents = events.filter((e) => {
    const eventStart = new Date(e.startTime);
    return eventStart >= dayStart && eventStart < dayEnd;
  });
  // Merge events with overrides
  const mergedEvents = todayEvents.map((event) => {
    const override = overrides.find((o) => o.sourceId === event.sourceId && shouldApplyOverride(o, event.startTime));

    if (!override) return event;

    // If cancelled, filter out
    if (override.isCancelled) return null;

    // Apply override modifications
    return {
      ...event,
      title: override.modifiedTitle || event.title,
      startTime: override.modifiedStartTime || event.startTime,
      endTime: override.modifiedEndTime || event.endTime,
      isOverridden: true,
    };
  });

  return mergedEvents.filter((e) => e !== null) as (CalendarEvent & { isOverridden?: boolean })[];
}

/**
 * Determines if an override applies to a specific event instance
 */
function shouldApplyOverride(override: EventOverride, eventStartTime: Date): boolean {
  const overrideDate = new Date(override.originalStartTime);
  overrideDate.setHours(0, 0, 0, 0);
  const eventDate = new Date(eventStartTime);
  eventDate.setHours(0, 0, 0, 0);

  return overrideDate.getTime() === eventDate.getTime();
}

/**
 * Gets unified dashboard data for a specific date
 */
export async function getUnifiedDashboard(date: Date): Promise<TodayTimeline> {
  // Fetch data from Postgres
  const events = await listDocs("events");
  const overrides = await listDocs("event_overrides");
  const athletes = await listDocs("athletes");
  const groups = await listDocs("groups");
  const attendances = await listDocs("attendances");

  // Merge calendar events with overrides for the specified date
  let mergedEvents = mergeEventsWithOverrides(events, overrides, date);

  // Add group schedule events for the specified date
  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setHours(23, 59, 59, 999);

  // against the id can be found again. Full stable instances come with F1.2.
  const dateKey = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;

  // Group sessions come from the shared occurrence source (stable ids, cancel / move / one-off, correct weekday)
  const occurrences = await getOccurrences(dayStart, new Date(dayEnd.getTime() + 1));
  occurrences
    .filter((o) => o.status !== "cancelled" && !o.personal)
    .forEach((o) => mergedEvents.push(occurrenceToEvent(o, `${o.groupName} - Training`)));

  // Group sessions are generated (no row to hold a done flag): a session is done once attendance exists
  const attendedEventIds = new Set(attendances.map((a: any) => a.eventId));
  mergedEvents = mergedEvents.map((e) => (attendedEventIds.has(e.id) ? { ...e, done: true } : e));

  // Return merged events with stats
  const atRisk = await getRedListAthletes();
  return {
    date,
    events: mergedEvents,
    stats: {
      totalAthletes: athletes.length,
      totalGroups: groups.length,
      trainingsToday: mergedEvents.length,
      pendingTasks: mergedEvents.filter((e) => e.type === "task" && !e.done).length,
      atRiskAthletes: atRisk.length,
    },
    atRiskAthletes: atRisk,
  };
}