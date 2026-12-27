/**
 * F0.3 — Zod validation schemas.
 * Every POST/PUT body is validated against these before reaching the route.
 * `coerce: true` on numbers accepts "22" and converts to 22.
 */
import { z } from "zod";

// ---------- helpers ----------

const isoDate = z.string().refine((v) => !isNaN(new Date(v).getTime()), {
  message: "Must be a valid ISO date string",
});

const coercedNumber = z.coerce.number();

// ---------- Athlete ----------

export const athleteCreateSchema = z.object({
  name: z.string().min(1, "Name is required"),
  level: z.string().optional(),
  age: coercedNumber.optional(),
  birthDate: z.union([z.literal(""), isoDate]).optional(),
  phone: z.string().optional(),
  // empty string = field cleared in the UI
  email: z.union([z.literal(""), z.string().email()]).optional(),
  parentPhone: z.string().optional(),
  guardianName: z.string().optional(),
  guardianRelation: z.string().optional(),
  guardianPhone: z.string().optional(),
  guardianEmail: z.union([z.literal(""), z.string().email()]).optional(),
  emergencyName: z.string().optional(),
  emergencyPhone: z.string().optional(),
  emergencyEmail: z.union([z.literal(""), z.string().email()]).optional(),
  notes: z.string().optional(),
  groups: z.array(z.string()).optional(),
  height: coercedNumber.optional(),
  weight: coercedNumber.optional(),
  restingHR: coercedNumber.optional(),
  maxHR: coercedNumber.optional(),
  experience: coercedNumber.optional(),
});

export const athleteUpdateSchema = athleteCreateSchema.partial().extend({
  goals: z.array(z.any()).optional(),
  tests: z.array(z.any()).optional(),
  zones: z.record(z.string(), z.any()).optional(),
  // dated height / weight measurements and signed documents (metadata only, no files yet)
  measurements: z.array(z.any()).optional(),
  documents: z.array(z.any()).optional(),
  injuries: z.string().optional(),
  injuryDate: z.string().optional(),
  allergies: z.string().optional(),
  medicalNotes: z.string().optional(),
  injured: z.boolean().optional(),
  injuryType: z.string().optional(),
  injuryNotes: z.string().optional(),
  injuryReturnDate: z.string().optional(),
  limitations: z.string().optional(),
  focus: z.string().optional(),
});

// ---------- Staff ----------

const staffFields = {
  role: z.enum(["coach", "instructor", "assistant", "professional", "admin"]).optional(),
  active: z.boolean().optional(),
  phone: z.string().optional(),
  email: z.union([z.literal(""), z.string().email()]).optional(),
  startDate: z.string().optional(),
  birthDate: z.union([z.literal(""), isoDate]).optional(),
  employmentType: z.enum(["employee", "freelance", "volunteer"]).optional(),
  hourlyRate: z.union([z.literal(""), coercedNumber]).optional(),
  emergencyName: z.string().optional(),
  emergencyPhone: z.string().optional(),
  notes: z.string().optional(),
  responsibilities: z.array(z.string()).optional(),
  assignments: z.array(z.any()).optional(),
  manualHours: z.array(z.any()).optional(),
  documents: z.array(z.any()).optional(),
  monthlyNotes: z.record(z.string(), z.string()).optional(),
};

export const staffCreateSchema = z.object({ name: z.string().min(1, "Name is required"), ...staffFields });
export const staffUpdateSchema = staffCreateSchema.partial();

// ---------- Group ----------

const scheduleSlotSchema = z.object({
  day: coercedNumber.min(0).max(6),
  start: z.object({ hour: coercedNumber.min(0).max(23), min: coercedNumber.min(0).max(59) }),
  end: z.object({ hour: coercedNumber.min(0).max(23), min: coercedNumber.min(0).max(59) }),
  sports: z.array(z.enum(["swim", "run", "bike", "gym"])).optional(),
});

const divisionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sports: z.array(z.enum(["swim", "run", "bike", "gym"])).min(1),
  subgroups: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      color: z.string().optional(),
      coachId: z.string().optional(),
      coachName: z.string().optional(),
      lanes: z.array(z.coerce.number().int().min(1).max(60)).optional(),
    })
  ),
  assignments: z.record(z.string(), z.string()),
  trials: z.record(z.string(), z.object({ until: z.string().min(1), prev: z.string() })).optional(),
});

export const groupCreateSchema = z.object({
  name: z.string().min(1, "Name is required"),
  coach: z.string().optional(),
  coachId: z.string().optional(),
  description: z.string().optional(),
  level: z.string().optional(),
  sport: z.string().optional(),
  maxAthletes: coercedNumber.optional(),
  color: z.string().optional(),
  schedule: z.array(scheduleSlotSchema).optional(),
  athletes: z.array(z.string()).optional(),
  branchId: z.string().optional(),
});

export const groupUpdateSchema = groupCreateSchema.partial().extend({
  goals: z.array(z.any()).optional(),
  notes: z.array(z.any()).optional(),
  divisions: z.array(divisionSchema).optional(),
  facilityId: z.string().optional(),
  attendDays: z.record(z.string(), z.array(z.coerce.number().int().min(0).max(6))).optional(),
});

// ---------- Training ----------

export const trainingCreateSchema = z.object({
  type: z.enum(["swim", "run", "bike", "gym"]),
  title: z.string().optional(),
  description: z.string().optional(),
  equipment: z.array(z.string()).optional(),
  steps: z.array(z.any()).optional(),
  notes: z.string().optional(),
  duration: coercedNumber.optional(),
  folderId: z.string().optional(),
});

export const trainingUpdateSchema = trainingCreateSchema.partial();

// ---------- Calendar Event ----------

export const eventCreateSchema = z.object({
  title: z.string().min(1, "Title is required"),
  type: z.enum(["run", "bike", "swim", "strength", "training", "task", "checkin", "call", "groupSchedule"]),
  startTime: isoDate,
  endTime: isoDate,
  athleteId: z.string().optional(),
  groupId: z.string().optional(),
  sourceId: z.string().optional(),
  done: z.boolean().optional(),
});

export const eventUpdateSchema = eventCreateSchema.partial();

// ---------- Event Override ----------

export const eventOverrideSchema = z.object({
  sourceId: z.string().min(1, "sourceId is required"),
  originalStartTime: isoDate,
  isCancelled: z.boolean().optional(),
  modifiedTitle: z.string().optional(),
  modifiedStartTime: isoDate.optional(),
  modifiedEndTime: isoDate.optional(),
  modifiedLocation: z.string().optional(),
});

// ---------- Training Assignment ----------

export const assignmentCreateSchema = z.object({
  trainingId: z.string().min(1, "trainingId is required"),
  trainingSnapshot: z.any().optional(),
  athleteId: z.string().optional(),
  groupId: z.string().optional(),
  startTime: isoDate,
  endTime: isoDate.optional(),
  notes: z.string().optional(),
});

export const assignmentUpdateSchema = assignmentCreateSchema.partial().extend({
  status: z.enum(["ATTENDED", "MISSED", "SICK", "INJURED", "PENDING", "LATE"]).optional(),
});

// ---------- Session exceptions (doc 18) ----------

export const sessionMoveSchema = z.object({
  startTime: isoDate,
  endTime: isoDate,
  note: z.string().optional(),
});

export const sessionCancelSchema = z.object({
  note: z.string().optional(),
});

export const sessionWorkoutSchema = z.object({
  training: z.looseObject({ id: z.string().min(1, "training.id is required") }),
});

const timeOfDay = z.enum(["day", "morning", "noon", "evening"]);
const sessionSports = z.array(z.enum(["swim", "run", "bike", "gym"]));

export const sessionExtraTimeSchema = z.object({
  startTime: isoDate,
  endTime: isoDate,
  /** personal sessions: a part of the day instead of an hour; null = back to an exact hour */
  timeOfDay: timeOfDay.nullable().optional(),
  /** the session's sports; [] = not set */
  sports: sessionSports.optional(),
});

export const sessionDuplicateSchema = z.object({
  targets: z
    .array(z.object({ startTime: isoDate, endTime: isoDate, timeOfDay: timeOfDay.optional() }))
    .min(1)
    .max(60),
});

export const sessionExtraSchema = z
  .object({
    groupId: z.string().min(1).optional(),
    athleteId: z.string().min(1).optional(),
    startTime: isoDate,
    endTime: isoDate,
    title: z.string().optional(),
    note: z.string().optional(),
    timeOfDay: timeOfDay.optional(),
    sports: sessionSports.optional(),
  })
  .refine((v) => !!v.groupId !== !!v.athleteId, { message: "Exactly one of groupId / athleteId is required" })
  .refine((v) => !v.timeOfDay || !!v.athleteId, { message: "A group session needs an exact hour" });

export const sessionAthletePlanSchema = z.object({
  mode: z.enum(["adapted", "replaced"]),
  scale: z.coerce.number().min(10).max(200).optional(),
  note: z.string().optional(),
  training: z.looseObject({ id: z.string().min(1) }).optional(),
});

export const sessionSplitSchema = z.object({
  facilityId: z.string().nullable().optional(),
  place: z.string().max(200).nullable().optional(),
  perLane: z.array(z.string().min(1)).optional(),
  coachId: z.string().nullable().optional(),
  levelCoaches: z.record(z.string(), z.string()).optional(),
  /** a patch: athleteId → true/false sets the one-time change, null removes it */
  attend: z.record(z.string(), z.boolean().nullable()).optional(),
  lanes: z.record(z.string(), z.array(z.coerce.number().int().min(1).max(60))).optional(),
  moves: z
    .array(z.object({ athleteId: z.string().min(1), divisionId: z.string().min(1), subgroupId: z.string().nullable() }))
    .optional(),
});

export const sessionVariantSchema = z.object({
  mode: z.enum(["inherit", "scaled", "replaced"]),
  lane: z.coerce.number().int().min(1).max(60).optional(),
  scale: z.coerce.number().min(10).max(200).optional(),
  note: z.string().optional(),
  training: z.looseObject({ id: z.string().min(1) }).optional(),
});

const executionStatus = z.enum(["done", "partial", "modified", "not_done"]);

export const sessionReportSchema = z.object({
  status: executionStatus,
});

export const sessionFeedbackSchema = z
  .object({
    athleteId: z.string().min(1).optional(),
    status: executionStatus.optional(),
    rpe: z.number().int().min(1).max(10).optional(),
    rating: z.number().int().min(1).max(5).optional(),
    tags: z.array(z.string()).optional(),
    note: z.string().max(1000).optional(),
    /** status "modified": the workout as it was done */
    performed: z.looseObject({ id: z.string().min(1), steps: z.array(z.any()) }).optional(),
  })
  .refine((v) => !!v.status || !!v.rpe || !!v.rating || !!v.note?.trim(), { message: "The feedback is empty" });

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

export const goalEventSchema = z.object({
  kind: z.enum(["race", "test", "camp", "goal"]),
  priority: z.enum(["A", "B", "C"]).optional(),
  title: z.string().trim().min(1, "title is required"),
  date: ymd,
  endDate: ymd.optional(),
  sport: z.enum(["swim", "bike", "run", "triathlon"]).optional(),
  location: z.string().optional(),
  distance: z.string().optional(),
  target: z.string().optional(),
  notes: z.string().optional(),
  ownerType: z.enum(["group", "athlete"]),
  ownerId: z.string().min(1, "ownerId is required"),
  plan: z.any().optional(),
  review: z.any().optional(),
  done: z.boolean().optional(),
});

const textMap = z.record(z.string(), z.string());
export const goalAthletePlanSchema = z.object({
  plan: textMap.optional(),
  review: textMap.optional(),
});

const alertRule = z
  .object({
    enabled: z.boolean(),
    windowDays: z.coerce.number().int().min(1).max(365),
    warningDays: z.coerce.number().int().min(0).max(365),
    dangerDays: z.coerce.number().int().min(0).max(365),
  })
  .refine((r) => r.dangerDays <= r.warningDays && r.warningDays <= r.windowDays, {
    message: "Expected dangerDays <= warningDays <= windowDays",
  });
export const goalAlertSettingsSchema = z.object({ A: alertRule, B: alertRule, C: alertRule });
