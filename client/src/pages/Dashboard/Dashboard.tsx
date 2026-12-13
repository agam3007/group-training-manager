import { Spinner } from "@/components/shared/Spinner";
import RaceAlerts from "../../components/dashboard/RaceAlerts";
import BirthdayAlerts from "../../components/dashboard/BirthdayAlerts";
import { useState, useEffect, useCallback } from "react";
import type { TodayTimeline } from "@/shared/types";
import type { CalendarEvent } from "@/shared/types/calendarEvent";
import { getDashboardToday } from "@/api/dashboard";
import { createEvent, deleteEvent, updateEvent } from "@/api/events";
import { createAssignment } from "@/api/trainingAssignment";

import "./Dashboard.css";

import TodayTimelineSchedule from "../../components/dashboard/TodayTimline";
import Stats from "../../components/dashboard/Stats";
import AthleteCheckins from "../../components/dashboard/AthleteCheckIns";
import AttendanceSession from "../../components/attendance/AttendanceSession";
import { getAthleteGroupsByGroupId } from "@/api/athleteGroup";
import { useLang } from "@/i18n/LanguageContext";

export default function Dashboard() {
  const { t } = useLang();
  const [attendanceEvent, setAttendanceEvent] = useState<CalendarEvent | null>(null);
  const [dashboardData, setDashboardData] = useState<TodayTimeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedGroupId] = useState<string | null>(null);
  const [selectedAthleteId] = useState<string | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Load unified dashboard data
  const loadDashboard = useCallback(async () => {
    try {
      const data = await getDashboardToday();
      setDashboardData(data);
    } catch (err) {
      console.error("Failed to load dashboard:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, refreshTrigger]);

  const handleAddEvent = async (event: CalendarEvent) => {
    try {
      const { id, createdAt, ...eventData } = event;
      const createdEvent = await createEvent(eventData);
      
      // If it's a group schedule event with a groupId, create training assignments for all athletes
      if (event.type === "groupSchedule" && event.groupId) {
        try {
          const athletes = await getAthleteGroupsByGroupId(event.groupId);
          
          // Create training assignment for each athlete
          for (const athlete of athletes) {
            await createAssignment({
              id: `${athlete.id}-${createdEvent.id}`,
              updatedAt: new Date(),
              athleteId: athlete.id,
              groupId: event.groupId,
              trainingId: "",
              startTime: event.startTime,
              endTime: event.endTime,
              status: "PENDING",
              createdAt: new Date(),
              notes: `Training assignment - ${event.title}`,
            });
          }
        } catch (err) {
          console.error("Failed to create training assignments:", err);
        }
      }
      
      setRefreshTrigger((prev) => prev + 1);
    } catch (err) {
      console.error("Failed to add event:", err);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    try {
      await deleteEvent(id);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err) {
      console.error("Failed to delete event:", err);
    }
  };

  const handleUpdateEvent = async (event: CalendarEvent) => {
    try {
      await updateEvent(event.id, event);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err) {
      console.error("Failed to update event:", err);
    }
  };

  const handleToggleDone = async (id: string) => {
    const event = dashboardData?.events.find((e) => e.id === id);
    if (!event) return;

    // Group sessions are marked in the field view
    if (event.type === "groupSchedule" && event.groupId) {
      setAttendanceEvent(event);
    } else {
      // For other events, just toggle done status
      await handleUpdateEvent({ ...event, done: !event.done });
    }
  };

  if (loading) {
    return <div className="dashboard-loading"><Spinner label={t("dash.loading")} /></div>;
  }

  if (!dashboardData) {
    return <div className="dashboard-error">{t("dash.loadFailed")}</div>;
  }

  // Filter events based on selection (ghosting logic)
  const filteredEvents = dashboardData.events.filter((event) => {
    if (selectedGroupId && event.groupId !== selectedGroupId) {
      return false;
    }
    if (selectedAthleteId && event.athleteId !== selectedAthleteId) {
      return false;
    }
    return true;
  });

  // Determine visible/ghosted events
  const visibleEvents = selectedGroupId || selectedAthleteId ? filteredEvents : dashboardData.events;
  const ghostedEvents = selectedGroupId || selectedAthleteId ? dashboardData.events.filter((e) => !filteredEvents.includes(e)) : [];
  return (
    <div className="dashboard-container">
      <h1 className="dashboard-title">{t("nav.dashboard")}</h1>

      <div className="dashboard-grid">
        <div className="dashboard-main">
          <TodayTimelineSchedule
            events={visibleEvents}
            ghostedEvents={ghostedEvents}
            onAdd={handleAddEvent}
            onUpdate={handleUpdateEvent}
            onDelete={handleDeleteEvent}
            onToggleDone={handleToggleDone}
          />

          <Stats
            athletes={dashboardData.stats.totalAthletes}
            groups={dashboardData.stats.totalGroups}
            trainingsToday={dashboardData.stats.trainingsToday}
            callsPending={dashboardData.stats.atRiskAthletes}
          />
        </div>

        <aside className="dashboard-sidebar">
          <RaceAlerts />
          <BirthdayAlerts />
          <AthleteCheckins athletes={dashboardData.atRiskAthletes} />
        </aside>
      </div>

      {attendanceEvent && (
        <AttendanceSession
          event={attendanceEvent}
          onClose={(saved) => {
            setAttendanceEvent(null);
            if (saved) setRefreshTrigger((prev) => prev + 1);
          }}
        />
      )}
    </div>
  );
}
