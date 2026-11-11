export interface GroupSessionStat {
  eventId: string;
  date: string; // ISO
  attended: number;
  missed: number;
}

export interface GroupAthleteStat {
  athleteId: string;
  attended: number;
  missed: number;
  rate: number | null; // null = no recorded sessions
}

export interface GroupWeekVolume {
  weekStart: string; // ISO, Sunday 00:00
  sessions: number;
  meters: number;
  minutes: number;
}

export interface GroupAnalytics {
  windowDays: number;
  attendance: {
    rate: number | null;
    sessionsCount: number;
    recent: GroupSessionStat[];
    perAthlete: GroupAthleteStat[];
  };
  volume: GroupWeekVolume[];
}
