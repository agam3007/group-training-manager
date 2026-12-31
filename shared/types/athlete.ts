export interface Athlete {
  id: string;

  name: string;

  level: string;

  age?: number; // legacy — prefer birthDate (age is derived from it)

  birthDate?: string; // YYYY-MM-DD

  experience?: number;

  phone?: string;

  email?: string;

  parentPhone?: string;

  height?: number;

  weight?: number;

  restingHR?: number;

  maxHR?: number;

  zones?: {
    hr?: number[];

    pace?: number[];

    power?: number[];
  };

  tests?: Test[];
  goals?: Goal[];

  injuries?: string;

  medicalNotes?: string;

  injured?: boolean;

  injuryType?: string;

  /** free notes about the current injury (treatment, what hurts, who treats) */
  injuryNotes?: string;

  /** expected return to training, YYYY-MM-DD */
  injuryReturnDate?: string;

  limitations?: string;

  focus?: string;

  notes?: string;

  lastCheckIn?: Date;

  guardianName?: string;
  guardianRelation?: string;
  guardianPhone?: string;
  guardianEmail?: string;

  measurements?: AthleteMeasurement[];
  documents?: AthleteDocument[];

  /** Missing = active. Inactive athletes are kept (history, may return) but leave lists and alerts. */
  status?: AthleteStatus;
  inactiveSince?: string; // YYYY-MM-DD
  leaveReason?: string;
  /** Every leave / return, oldest first. */
  statusHistory?: AthleteStatusEvent[];
}

export type AthleteStatus = "active" | "inactive";

export type AthleteStatusEvent = {
  status: AthleteStatus;
  date: string; // YYYY-MM-DD
  reason?: string;
};

/** Dated height / weight reading (growth history). */
export type AthleteMeasurement = {
  id: string;
  date: string;
  height?: number;
  weight?: number;
};

export type AthleteDocumentType = "medical" | "insurance" | "media" | "terms" | "other";

/** A signed form / consent. Metadata only: files are not stored yet. */
export type AthleteDocument = {
  id: string;
  type: AthleteDocumentType;
  signedAt?: string;
  expiresAt?: string;
  note?: string;
};

export type Goal = {
  id: string;

  title: string;

  type: "general" | "race";

  raceName?: string;

  location?: string;

  target?: string;

  date: string;

  createdAt: string;

  plan?: {
    pacing?: string;
    nutritionPre?: string;
    nutritionDuring?: string;
    hydration?: string;
    gear?: string;
    schedule?: string;
    notes?: string;
  };

  review?: {
    actualPacing?: string;
    actualNutrition?: string;
    whatWorked?: string;
    whatNot?: string;
    notes?: string;
  };

  done?: boolean;
};

export type Test = {
  id: string;
  sport: "run" | "bike" | "swim";
  type: string; // 5k / ftp / 400m
  value: number; // תמיד בשניות או וואטים
  date: string;
  zones: any;
  /** a result of a test protocol: what it measures (value's unit), the protocol and the run it came from */
  metric?: string;
  protocolId?: string;
  protocolName?: string;
  runId?: string;
};
