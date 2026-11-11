import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { Athlete, Goal, Group, TrainingTime } from "@/shared/types";
import { groupLabel } from "@/components/groups/labels";
import { useLang } from "@/i18n/LanguageContext";

const SPORTS = ["run", "bike", "swim", "triathlon", "gym"];
const LEVELS = ["beginner", "intermediate", "advanced", "elite"];
const COLORS = ["#2563EB", "#0D9488", "#D97706", "#DC2626", "#7C3AED"];

const pad = (n: number) => n.toString().padStart(2, "0");
const toTime = (t?: { hour: number; min: number }) => (t ? `${pad(t.hour)}:${pad(t.min)}` : "");
const fromTime = (v: string) => {
  const [hour, min] = v.split(":").map(Number);
  return { hour: hour || 0, min: min || 0 };
};

function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="gd-modal-bg" onClick={onClose}>
      <div className={`gd-modal${wide ? " wide" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="gd-modal-head">
          <h3>{title}</h3>
          <button className="gd-icon-btn" onClick={onClose} aria-label="close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- edit group

export function EditGroupDialog({ group, onSave, onClose }: { group: Group; onSave: (g: Group) => Promise<void>; onClose: () => void }) {
  const { t } = useLang();
  const [data, setData] = useState<Group>({ ...group, schedule: group.schedule.map((s) => ({ ...s })) });
  const [saving, setSaving] = useState(false);

  const setRow = (i: number, patch: Partial<TrainingTime>) =>
    setData((d) => ({ ...d, schedule: d.schedule.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) }));

  const save = async () => {
    setSaving(true);
    try {
      await onSave(data);
    } catch (err) {
      console.error("Failed to save group:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("gd.editDetails")} onClose={onClose} wide>
      <div className="gd-form">
        <label>{t("groups.name")}</label>
        <input value={data.name} onChange={(e) => setData({ ...data, name: e.target.value })} />

        <div className="gd-form-row">
          <div>
            <label>{t("groups.coach")}</label>
            <input value={data.coach ?? ""} onChange={(e) => setData({ ...data, coach: e.target.value })} />
          </div>
          <div>
            <label>{t("gd.maxAthletes")}</label>
            <input type="number" min={1} value={data.maxAthletes ?? ""} onChange={(e) => setData({ ...data, maxAthletes: Number(e.target.value) })} />
          </div>
        </div>

        <div className="gd-form-row">
          <div>
            <label>{t("groups.sport")}</label>
            <select value={data.sport ?? ""} onChange={(e) => setData({ ...data, sport: e.target.value })}>
              <option value="">—</option>
              {SPORTS.map((s) => (
                <option key={s} value={s}>
                  {groupLabel(t, "group.sport", s)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>{t("groups.level")}</label>
            <select value={data.level ?? ""} onChange={(e) => setData({ ...data, level: e.target.value })}>
              <option value="">—</option>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {groupLabel(t, "group.level", l)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label>{t("groups.color")}</label>
        <div className="gd-colors">
          {COLORS.map((c) => (
            <button key={c} type="button" className={`gd-color${data.color === c ? " sel" : ""}`} style={{ background: c }} onClick={() => setData({ ...data, color: c })} aria-label={c} />
          ))}
        </div>

        <label>{t("gd.schedule")}</label>
        {data.schedule.map((s, i) => (
          <div className="gd-sched-row" key={i}>
            <select value={s.day} onChange={(e) => setRow(i, { day: Number(e.target.value) })}>
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <option key={d} value={d}>
                  {t(`day.full.${d}`)}
                </option>
              ))}
            </select>
            <input type="time" value={toTime(s.start)} onChange={(e) => setRow(i, { start: fromTime(e.target.value) })} />
            <input type="time" value={toTime(s.end)} onChange={(e) => setRow(i, { end: fromTime(e.target.value) })} />
            <button className="gd-icon-btn" onClick={() => setData((d) => ({ ...d, schedule: d.schedule.filter((_, idx) => idx !== i) }))} aria-label={t("groups.cancel")}>
              <X size={16} />
            </button>
          </div>
        ))}
        <button
          className="gd-add-row"
          onClick={() => setData((d) => ({ ...d, schedule: [...d.schedule, { day: 0, start: { hour: 18, min: 0 }, end: { hour: 19, min: 0 } }] }))}
        >
          <Plus size={14} />
          {t("gd.addSeries")}
        </button>
      </div>

      <div className="gd-modal-actions">
        <button className="gd-btn" onClick={onClose}>
          {t("groups.cancel")}
        </button>
        <button className="gd-btn primary" onClick={save} disabled={saving || !data.name.trim()}>
          {t("poolside.save")}
        </button>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------- add athletes

export function AddAthletesDialog({
  all,
  members,
  onAdd,
  onClose,
}: {
  all: Athlete[];
  members: Athlete[];
  onAdd: (ids: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const memberIds = new Set(members.map((m) => m.id));
  const candidates = all.filter((a) => !memberIds.has(a.id) && a.name.toLowerCase().includes(search.toLowerCase()));

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const add = async () => {
    setSaving(true);
    try {
      await onAdd(selected);
    } catch (err) {
      console.error("Failed to add athletes:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("gd.addAthletes")} onClose={onClose}>
      <div className="gd-form">
        <input placeholder={t("gd.searchAthlete")} value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        <div className="gd-pick-list">
          {candidates.length === 0 && <div className="gd-empty">{t("gd.noCandidates")}</div>}
          {candidates.map((a) => (
            <button key={a.id} type="button" className={`gd-pick${selected.includes(a.id) ? " sel" : ""}`} onClick={() => toggle(a.id)}>
              {a.name}
            </button>
          ))}
        </div>
      </div>
      <div className="gd-modal-actions">
        <button className="gd-btn" onClick={onClose}>
          {t("groups.cancel")}
        </button>
        <button className="gd-btn primary" onClick={add} disabled={selected.length === 0 || saving}>
          {t("gd.addSelected").replace("{n}", String(selected.length))}
        </button>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- add goal

export function AddGoalDialog({ onSave, onClose }: { onSave: (g: Goal) => Promise<void>; onClose: () => void }) {
  const { t } = useLang();
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await onSave({ id: Date.now().toString(), title: title.trim(), location, date, type: "general", createdAt: new Date().toISOString() });
    } catch (err) {
      console.error("Failed to save goal:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("gd.addGoal")} onClose={onClose}>
      <div className="gd-form">
        <label>{t("gd.goalTitle")}</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <label>{t("gd.goalLocation")}</label>
        <input value={location} onChange={(e) => setLocation(e.target.value)} />
        <label>{t("gd.goalDate")}</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="gd-modal-actions">
        <button className="gd-btn" onClick={onClose}>
          {t("groups.cancel")}
        </button>
        <button className="gd-btn primary" onClick={save} disabled={!title.trim() || saving}>
          {t("poolside.save")}
        </button>
      </div>
    </Dialog>
  );
}
