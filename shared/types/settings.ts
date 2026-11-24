/** Organisation settings (wireframe settings.html + doc 18 §11). */

export interface Season {
  id: string;
  name: string; // "2026/27"
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: "active" | "archived";
  /** how the organisation looked when the season was closed */
  snapshot?: SeasonSnapshot;
  createdAt: string;
}

export interface SeasonSnapshot {
  takenAt: string;
  athletes: number;
  groups: { id: string; name: string; athletes: number; series: number }[];
}

export interface Branch {
  id: string;
  name: string;
  manager?: string;
  /** free text: pool, gym, running track... */
  facilities?: string;
  createdAt: string;
}

/** One test in the catalog. A new version archives the previous one of the same sport + name (never deletes it). */
export interface TestCatalogEntry {
  id: string;
  sport: string; // swim | run | bike | land | ...
  name: string;
  version: number;
  status: "active" | "archived";
  /** intensity zones this test sets, e.g. "Z1-Z5"; empty = no zones */
  zones?: string;
  createdAt: string;
}

/** An external professional (physio, nutritionist...) and the athletes assigned to them. */
export interface Professional {
  id: string;
  name: string;
  profession: string;
  specialty?: string;
  athleteIds: string[];
  createdAt: string;
}

/** Org-level training settings kept in app_settings. */
export interface LoadSettings {
  /** id of the load method (see client/src/load/loadEngine.ts) */
  method: string;
}
