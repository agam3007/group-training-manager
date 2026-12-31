import express from "express";
import cors from "cors";

import groupRoutes from "./routes/Groups";
import athleteRoutes from "./routes/Athlete";
import trainingRoutes from "./routes/Trainings";
import workoutBlockRoutes from "./routes/WorkoutBlocks";
import programRoutes from "./routes/Programs";
import planRoutes from "./routes/Plans";
import blockRoutes from "./routes/Blocks";
import eventRoutes from "./routes/CalendarEvent";
import athleteGroupRoutes from "./routes/AthleteGroup";
import trainingAssignmentRoutes from "./routes/TrainingAssginment";
import dashboardRoutes from "./routes/Dashboard";
import attendanceRoutes from "./routes/Attendance";
import notesRoutes from "./routes/Notes";
import programTemplateRoutes from "./routes/ProgramTemplates";
import mesoBlockRoutes from "./routes/MesoBlocks";
import plannedWeekRoute from "./routes/PlannedWeeks";
import scheduledWorkoutRoutes from "./routes/ScheduledWorkouts";
import folderRoutes from "./routes/Folders";
import staffRoutes from "./routes/Staff";
import goalRoutes from "./routes/Goals";
import authRoutes from "./routes/Auth";
import sessionRoutes from "./routes/Sessions";
import publicationRoutes from "./routes/Publications";
import athletePortalRoutes from "./routes/AthletePortal";
import weekToolsRoutes from "./routes/WeekTools";
import orgSettingsRoutes from "./routes/OrgSettings";
import libraryRoutes from "./routes/Library";
import watchRoutes from "./routes/Watch";
import testRoutes from "./routes/Tests";
import { requireAuth } from "./auth/middleware";
import { getTenantIdFromContext } from "./db/tenantContext";
import { scheduleWatchPush } from "./services/watchService";
import { getTenantId, query } from "./db";
import { ensureSchema } from "./db/ensureSchema";

const app = express();
// CORS_ORIGINS = the site's addresses, comma-separated (production). Unset = open (local development).
const allowed = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);
app.use(cors(allowed.length ? { origin: allowed } : undefined));
app.use(express.json());

// Health check — unauthenticated (uptime ping / DB keep-alive)
app.get("/health", async (_req, res) => {
  try {
    await query("SELECT 1");
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false });
  }
});

// Everything below requires a valid Supabase Auth token (F0.2)
app.use(requireAuth);

// a change made on the board reaches the linked athletes' watches a few seconds later (see watchService)
app.use((req, res, next) => {
  if (req.method !== "GET" && !req.path.startsWith("/watch") && !req.path.startsWith("/auth") && !req.path.startsWith("/tests")) {
    const tenantId = getTenantIdFromContext();
    res.on("finish", () => {
      if (res.statusCode >= 400) return;
      if (tenantId) scheduleWatchPush(tenantId);
      else getTenantId().then(scheduleWatchPush).catch(() => {});
    });
  }
  next();
});

app.use("/auth", authRoutes);
app.use("/groups", groupRoutes);
app.use("/athletes", athleteRoutes);
app.use("/trainings", trainingRoutes);
app.use("/workout-blocks", workoutBlockRoutes);
app.use("/programs", programRoutes);
app.use("/program-templates", programTemplateRoutes);
app.use("/meso-blocks", mesoBlockRoutes);
app.use("/planned-weeks", plannedWeekRoute);
app.use("/scheduled-workouts", scheduledWorkoutRoutes);
app.use("/plans", planRoutes);
app.use("/blocks", blockRoutes);
app.use("/events", eventRoutes);
app.use("/athlete-groups", athleteGroupRoutes);
app.use("/training-assignments", trainingAssignmentRoutes);
app.use("/dashboard", dashboardRoutes);
app.use("/attendance", attendanceRoutes);
app.use("/notes", notesRoutes);
app.use("/folders", folderRoutes);
app.use("/staff", staffRoutes);
app.use("/goals", goalRoutes);
app.use("/sessions", sessionRoutes);
app.use("/publications", publicationRoutes);
app.use("/athlete-portal", athletePortalRoutes);
app.use("/week-tools", weekToolsRoutes);
app.use("/org-settings", orgSettingsRoutes);
app.use("/library", libraryRoutes);
app.use("/watch", watchRoutes);
app.use("/tests", testRoutes);

const PORT = Number(process.env.PORT) || 3001; // the host (Render) sets PORT
ensureSchema().then(() => {
  app.listen(PORT, () => {
    console.log(`Backend running on port ${PORT}${allowed.length ? ` (CORS: ${allowed.join(", ")})` : " (CORS open)"}`);
  });
});