# נקודת בדיקה (Checkpoint) — 2026-11-18

> לפתיחת סשן חדש: קראו קודם את המסמך הזה, אחר כך [18-schedule-unified-design.md](18-schedule-unified-design.md) (העיצוב + §12 סטטוס בנייה מפורט) ו-[17-ui-alignment-handoff.md](17-ui-alignment-handoff.md) (כללי העבודה והמוסכמות מסבבי ה-UI הראשונים).

## 1. איפה אנחנו (במשפט)

הלוח השבועי `/board` החליף את `/schedule` ונבנו עליו שכבת אימונים אישיים, נוכחות מורחבת, דיווח ביצוע, מולטי-ספורט, ישות יעדים/תחרויות עם עדיפות A/B/C, תכנון תחרות אישי לכל ספורטאי, התראות תחרות, וחיבור ראשון לתכנון העונה (פס תוכנית בראש הלוח). **שלבים 1–4 מתוכנית הבנייה (doc 18 §10) בוצעו; שלב 5 (חיבור תכנון עונה) בחלקו.**

## 2. Commits שנוספו בסשן (ענף `dev`, מהישן לחדש)

`6ba4dfa` שכבה אישית · `766a9ce` מקור מופעים אחד לדאשבורד ול-`/events` · `093ba24` נוכחות מורחבת (LATE/EXCUSED) · `c949b4e` דיווח ביצוע · `4f01840` החלפת `/schedule` בלוח · `4cb870b` מולטי-ספורט (מקטעים) · `b560d9e` מבט ממוזג של ספורטאי (אימונים ישנים, לצפייה) · `1e1f126` פאנל ספרייה מיושר חלקית · `b24ee62` כרטיס "אימונים קרובים" בפרופיל · `7a0622b` ישות `goal_events` + מיגרציה · `80935c0` חיבור פרופיל/קבוצה ליעדים · `f1c3461` תכנון תחרות אישי + התראות A/B/C + תיקון פופאפים.

## 3. עבודה שלא נשמרה ב-commit (ממתינה לאישור המשתמשת)

כלל קבוע: **לא עושים commit לפני שהמשתמשת מאשרת שזה עובד** (ראו זיכרון `feedback-no-commit-without-approval`).

| קובץ | מה |
|---|---|
| `server/src/services/programService.ts` (חדש) | פתרון בעלים של תוכנית (`assigneeId`/שם), שיקוף `macroEvents` ל-`goal_events`, הקשר שבוע (`getWeekContexts`) |
| `server/src/routes/Programs.ts` | `GET /programs/context`, `assigneeId` בקריאה/שמירה, סנכרון יעדים בשמירת תוכנית |
| `shared/types/periodization.ts` | `Program.assigneeId`, `ProgramWeekContext` |
| `client/src/pages/Board/ProgramBar.tsx` (חדש) + `Board.tsx/.css` | פס תוכנית בראש הלוח (רק כשיש סינון קבוצה/ספורטאי) |
| `client/src/api/program.ts` | `getProgramContext` (ב-`fetch`, ראו §6) |
| `client/src/pages/TrainingPlan/ProgramCalendarPage.tsx` | יעדי הבעלים כעוגנים (קריאה בלבד) בלוח התוכנית |
| `client/src/api/api.ts` | **לא שלי** — המשתמשת/סשן אחר הוסיפה interceptor שמצרף טוקן ודייר לבקשות axios. להשאיר. |
| `server/scripts/seedDemoProgram.ts` (חדש) | תוכנית דמו למעוז (ראו §4) |
| `docs/to-be/18-…` | עדכוני סטטוס |

**מצב אימות:** הקוד מתקמפל (שרת `npx tsc --noEmit`, לקוח `npx tsc -b`); הפונקציות והנתיב נבדקו מול ה-DB האמיתי; **המשתמשת דיווחה שהפס לא הופיע בלוח** — נמצאה סיבה סבירה (בקשת axios בלי הרשאה → עברה ל-`fetch`, ובמקביל נוסף interceptor ב-`api.ts`), **עוד לא אושר שזה עובד**. אם עדיין לא מופיע: F12 → Network → `programs/context` (סטטוס/תשובה) + טרמינל השרת.

## 4. נתונים שנכתבו ל-DB האמיתי (לא בקוד!)

1. תיקוני סכמה שרצו ידנית (אותם תיקונים שהשרת מריץ בעלייה, `ensureSchema`): אילוץ נוכחות מורחב, `session_reports`, `goal_events`, `goal_athlete_plans`, `app_settings`.
2. מיגרציה `server/scripts/migrateMacroEvents.ts --apply`: 6 תחרויות של "מעוז" (3×B, 2×C, 1×A "אליפות ישראל אילת" 4.12) מ-`macroEvents` ל-`goal_events` (id `macro-…`). האירוע "5k test" (תאריך יחסי, בלי בעלים) דולג.
3. **נתוני דמו** (`seedDemoProgram.ts --apply`): תוכנית `demo-maoz` "דמו — מעוז 6 שבועות" (שבוע 1 = 2.11.2026; Build→Peak→Taper; שני/חמישי), 3 פאזות, 6 שבועות מתוכננים, 12 אימונים מתוכננים, ו-36 רשומות Apply (`training_assignments` עם `notes` שמכיל `PROGRAM_APPLY:demo-maoz`). **הסרה:** `cd server && npx ts-node --transpile-only scripts/seedDemoProgram.ts --remove`.
4. המשתמשת יצרה בעצמה בדיקות (למשל יעד "מירוץ הלילה מודיעין" 19.11).

## 5. החלטות שהמשתמשת קיבלה (לא לשאול שוב)

- מולטי-ספורט = **מקטעים עם ענף לכל מקטע** בעורך; עיצוב העורך ישונה בהמשך (שלב 3א).
- יעדים = **ישות חדשה אחת** (`goal_events`), לקבוצה **או** לספורטאי; תחרות עם עדיפות **A מטרה / B משנה / C אימונית**.
- **תכנון תחרות אישי לכל ספורטאי** (גם בתחרות קבוצתית). **ימי טייפר לא על הלוח** — בתכנון העונה לפי הגדרת התוכנית.
- **התראת תחרות** בדאשבורד, **ספים ניתנים להגדרה** לכל עדיפות (A/B/C): התחלה/כתום/אדום, והפעלה/כיבוי.
- **RPE הוא של הספורטאי**, לא של המאמן (צד ספורטאי בהמשך).
- תכנון העונה הקיים **נשאר כמו שהוא**; הלוח מתחבר אליו. **אימוני תוכנית מגיעים ללוח רק אחרי Apply** (בלי שכבת תוכן חיה).
- שלד שבוע כפלייסהולדרים ("מהתוכנית — מלא תוכן") **ממתין להחלטה** — מחייב שינוי בעורך התוכנית.

## 6. מוסכמות ומלכודות (נלמד בדרך הקשה)

- **הרשאה רק ב-`fetch`:** `auth/attachAuth.ts` מצרף טוקן ודייר ל-`window.fetch` בלבד. קריאות axios (`api/api.ts`: program, mesoBlock, plannedWeek, scheduledWorkout…) היו בלי הרשאה; נוסף interceptor (לא מאומת, ראו §3). קוד חדש — `fetch`.
- **קבצים ב-CRLF:** רוב קבצי המקור עם `\r\n`. עריכה בסקריפט פייתון חייבת לנרמל (`replace('\r\n','\n')`) לפני התאמה ולהחזיר CRLF; אחרת ההחלפה נכשלת בשקט.
- **בדיקה ויזואלית** (אין התחברות): `harness.html` + `src/harness.tsx` זמניים עם `window.fetch` מדומה (ולקריאות axios: `api.defaults.adapter`), `npx vite --port 5199`, Chrome headless `--screenshot`; למחוק את הקבצים ולסגור את הפורט (`netstat`+`taskkill`) לפני סיום. CSS של דף נטען רק אם מייבאים אותו ב-harness.
- **מול ה-DB האמיתי** מריצים סקריפט `ts-node --transpile-only scripts/_tmp.ts` (למחוק אחרי). כתיבות — רק כשהמשתמשת ביקשה.
- ערכי ריצה בשרת: `import type` בלבד מ-`@shared/types` (ערכים בזמן ריצה לא נפתרים); עזרים משותפים בשרת ב-`server/src/utils`.
- כל מסמך/ממשק בעברית ו-RTL; כל מחרוזת ב-`client/src/i18n/translations.ts` (אנגלית + עברית); עיצוב מטוקנים (`var(--…)`), קידומות `bd-` (לוח), `gd-`/`ap-` (קבוצה/פרופיל), `ra-` (התראות).
- פופאפים: **אחד גלוי בכל רגע** (בקשה מפורשת אחרי באג של שלושה ערימה).

## 7. מבנה מערכת התוכניות הקיימת (לחיבור שלב 5)

`Program` (ענף, קבוצה/יחיד **לפי שם**, תאריכים או שבועות, `macroEvents`) ← `meso_blocks` (פאזה, דפוס 2:1/3:1, `startWeekNumber`+`durationWeeks`) ← `planned_weeks` (נפח-מטרה בש׳, פילוח אזורים, `focus` — ערך ידני Base/Build/Peak/Taper/Deload דורס חישוב) ← `scheduled_workouts` (שבוע + יום 1=שני…7, ריק או מהספרייה). **Apply** (`ProgramCalendarView.applyProgramToTarget`) יוצר `training_assignments` לכל ספורטאי בקבוצה. שבועות התוכנית מתחילים **בשני**; הלוח מתחיל **בראשון** (הפס משתמש ברביעי כנציג השבוע). הקובץ `ProgramCalendarView.tsx` (1,600 שורות) לא שונה.

## 8. הבא בתור

1. אישור שהפס מופיע + commit לעבודה שבסעיף 3.
2. **שלב 5 חלק ב':** שלד שבוע בלוח (דורש החלטה ושינוי בעורך התוכנית), "מתוכנן מול יעד" לפי מדד עומס (תלוי במנוע העומס), עריכת תוכנית מהלוח.
3. **שלב 6:** פרסום (מצבים, snapshot, "פרסם הכל שמוכן"); **שלב 7:** לוח מנהל.
4. הרשימה המלאה של החוב הפתוח: בסוף doc 18 §12 ("רשימת החוב הפתוח") — כולל מסך הגדרות ארגוני, מדריך נלווה לתחרות, צד ספורטאי (RPE/פידבק), הרשאות (חסום בזרימת הזמנה), מחיקת קבצי הלוח הישן (`pages/Schedule`, `Calendar.tsx`), הספרייה המלאה (3א).

## 9. הרצה

```
cd server && npm run dev            # http://localhost:3001 (דורש server/.env)
cd client && npm run dev            # http://localhost:5173
cd server && npx tsc --noEmit       # טיפוסים שרת
cd client && npx tsc -b             # טיפוסים לקוח
```

קובץ `package-lock.json` ריק בשורש — לא להכניס ל-git (למחיקה).

## 10. עדכון סוף היום (2026-11-18)

נעשו ונשמרו ב-commit: פס תוכנית, שלד שבוע (`0114f7b`). **ממתין לאישור (לא ב-commit):** פרסום (שלב 6) ולוח מנהל (שלב 7) — ראו doc 18 §12 (שני הסעיפים האחרונים). קבצים: `shared/types/publication.ts`, `server/src/services/publicationService.ts`, `server/src/routes/Publications.ts`, `POST /sessions/bulk-cancel`, `client/src/pages/Board/PublishControl.tsx`, `client/src/pages/AdminBoard/*`, `api/publications.ts`. אומת: קומפילציה + צילומי מסך עם נתוני דמו ופונקציות מול ה-DB; לא נבדק בדפדפן אמיתי מול השרת.

גם ממתין: דף השבוע של הספורטאי + דיווח RPE (`server/src/services/athletePortalService.ts`, `routes/AthletePortal.ts`, `client/src/pages/AthleteWeek/`, `shared/types/athletePortal.ts`) ומנוע העומס (`client/src/load/loadEngine.ts`). החלטות: עומס = משך בלבד כרגע, בנוי להחלפה; פרסום חייב להגיע לספורטאי (לא כפתור בלי פונקציונליות).
