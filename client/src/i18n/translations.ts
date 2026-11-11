/**
 * F0.4 — Translation dictionary.
 * Flat keys, two languages. When a feature adds strings, they go here.
 * TypeScript will catch missing keys once we add a type for the `en` keys.
 */

export type Lang = "he" | "en";

export const translations: Record<Lang, Record<string, string>> = {
  en: {
    // Login
    "login.title": "Group Training Manager",
    "login.email": "Email",
    "login.password": "Password",
    "login.submit": "Sign In",
    "login.signingIn": "Signing in…",
    "login.invalid": "Invalid login credentials",

    // Sidebar
    "nav.dashboard": "Dashboard",
    "nav.schedule": "Schedule",
    "nav.groups": "Groups",
    "nav.athletes": "Athletes",
    "nav.trainingPlans": "Training Plans",
    "nav.admin": "Platform Admin",
    "nav.signOut": "Sign out",

    // Dashboard
    "dash.todaySchedule": "Today's Schedule",
    "dash.atRisk": "At-Risk Athletes",
    "dash.noAthletesAtRisk": "No athletes at risk",
    "dash.stats.athletes": "Athletes",
    "dash.stats.groups": "Groups",
    "dash.stats.trainingsToday": "Trainings today",
    "dash.stats.atRisk": "At risk",
    "dash.attention": "Needs attention",
    "dash.prepare": "Prepare",
    "dash.daysAgo": "{n} days ago",
    "dash.today": "today",
    "dash.noAttention": "Nothing needs attention right now",
    "dash.reason.missed": "Missed {n} sessions",
    "dash.reason.injured": "Injury reported",
    "dash.reason.noContact": "No contact for {n} days",
    "dash.markAttendance": "Mark attendance",
    "dash.markDone": "Mark done",
    "dash.done": "Done",
    "dash.addEvent": "Add event",
    "dash.noEvents": "Nothing scheduled today",
    "dash.edit": "Edit",
    "dash.delete": "Delete",
    "dash.type.training": "Training",
    "dash.type.task": "Task",
    "dash.type.call": "Call",
    "dash.type.checkin": "Check-in",
    "dash.type.groupSchedule": "Group session",
    "dash.loading": "Loading dashboard...",
    "dash.loadFailed": "Failed to load dashboard data",

    // Header
    "header.selectTenant": "Select tenant",

    // Common
    "common.loading": "Loading…",
    "common.cancel": "Cancel",
    "common.save": "Save",
    "common.delete": "Delete",
    "common.edit": "Edit",
    "common.add": "Add",
    "common.search": "Search…",
  },

  he: {
    // Login
    "login.title": "מנהל אימונים קבוצתי",
    "login.email": "אימייל",
    "login.password": "סיסמה",
    "login.submit": "התחברות",
    "login.signingIn": "מתחבר…",
    "login.invalid": "אימייל או סיסמה שגויים",

    // Sidebar
    "nav.dashboard": "לוח בקרה",
    "nav.schedule": "לוח שבועי",
    "nav.groups": "קבוצות",
    "nav.athletes": "ספורטאים",
    "nav.trainingPlans": "תוכניות אימון",
    "nav.admin": "ניהול מערכת",
    "nav.signOut": "התנתקות",

    // Dashboard
    "dash.todaySchedule": "לוז היום",
    "dash.atRisk": "ספורטאים בסיכון",
    "dash.noAthletesAtRisk": "אין ספורטאים בסיכון",
    "dash.stats.athletes": "ספורטאים",
    "dash.stats.groups": "קבוצות",
    "dash.stats.trainingsToday": "אימונים היום",
    "dash.stats.atRisk": "בסיכון",
    "dash.attention": "דורש תשומת לב",
    "dash.prepare": "הכן",
    "dash.daysAgo": "לפני {n} ימים",
    "dash.today": "היום",
    "dash.noAttention": "אין כרגע דבר שדורש תשומת לב",
    "dash.reason.missed": "החמיץ {n} אימונים",
    "dash.reason.injured": "דווחה פציעה",
    "dash.reason.noContact": "אין קשר {n} ימים",
    "dash.markAttendance": "סמן נוכחות",
    "dash.markDone": "סמן כבוצע",
    "dash.done": "בוצע",
    "dash.addEvent": "הוסף אירוע",
    "dash.noEvents": "אין אירועים להיום",
    "dash.edit": "עריכה",
    "dash.delete": "מחיקה",
    "dash.type.training": "אימון",
    "dash.type.task": "משימה",
    "dash.type.call": "שיחה",
    "dash.type.checkin": "בדיקת מצב",
    "dash.type.groupSchedule": "אימון קבוצה",
    "dash.loading": "טוען לוח בקרה...",
    "dash.loadFailed": "טעינת לוח הבקרה נכשלה",

    // Header
    "header.selectTenant": "בחר מועדון",

    // Common
    "common.loading": "טוען…",
    "common.cancel": "ביטול",
    "common.save": "שמירה",
    "common.delete": "מחיקה",
    "common.edit": "עריכה",
    "common.add": "הוספה",
    "common.search": "חיפוש…",
  },
};