import { useState } from "react";
import { X } from "lucide-react";
import type { AssignmentRole, Group, StaffAssignment, StaffDocument, StaffDocumentType, StaffManualHours } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { ASSIGNMENT_ROLES, STAFF_DOC_TYPES } from "@/components/staff/staffUtils";

const today = () => new Date().toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");

function Dialog({ title, onClose, children, onSave, disabled, saveLabel }: { title: string; onClose: () => void; children: React.ReactNode; onSave: () => void; disabled?: boolean; saveLabel?: string }) {
  const { t } = useLang();
  return (
    <div className="ap-modal-bg" onClick={onClose}>
      <div className="ap-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="ap-modal-head">
          <h3>{title}</h3>
          <button className="ap-icon-btn" onClick={onClose} aria-label={t("groups.cancel")}>
            <X size={18} />
          </button>
        </div>
        <div className="ap-form">{children}</div>
        <div className="ap-modal-actions">
          <button className="ap-btn" onClick={onClose}>
            {t("groups.cancel")}
          </button>
          <button className="ap-btn primary" onClick={onSave} disabled={disabled}>
            {saveLabel ?? t("poolside.save")}
          </button>
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------- assignment

export function AssignmentDialog({ groups, onSave, onClose }: { groups: Group[]; onSave: (a: StaffAssignment) => Promise<void>; onClose: () => void }) {
  const { t } = useLang();
  const [groupId, setGroupId] = useState("");
  const [role, setRole] = useState<AssignmentRole>("instructor");
  const [allSlots, setAllSlots] = useState(true);
  const [slots, setSlots] = useState<number[]>([]);
  const [from, setFrom] = useState(today());
  const [saving, setSaving] = useState(false);

  const group = groups.find((g) => g.id === groupId);

  const save = async () => {
    setSaving(true);
    try {
      await onSave({ id: Date.now().toString(), groupId, role, slots: allSlots || slots.length === 0 ? null : slots, from, to: null });
    } catch (err) {
      console.error("Failed to save assignment:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("st.addAssignment")} onClose={onClose} onSave={save} disabled={!groupId || !from || saving}>
      <label>{t("st.group")}</label>
      <select
        value={groupId}
        onChange={(e) => {
          setGroupId(e.target.value);
          setAllSlots(true);
          setSlots([]);
        }}
      >
        <option value="">{t("ap.pickGroup")}</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>

      <label>{t("st.assignmentRole")}</label>
      <select value={role} onChange={(e) => setRole(e.target.value as AssignmentRole)}>
        {ASSIGNMENT_ROLES.map((r) => (
          <option key={r} value={r}>
            {t(`st.assign.${r}`)}
          </option>
        ))}
      </select>

      {group && group.schedule.length > 0 && (
        <>
          <label>{t("st.whichSessions")}</label>
          <label className="ap-check">
            <input type="checkbox" checked={allSlots} onChange={(e) => setAllSlots(e.target.checked)} />
            {t("st.allSessions")}
          </label>
          {!allSlots &&
            group.schedule.map((s, i) => (
              <label className="ap-check" key={i}>
                <input type="checkbox" checked={slots.includes(i)} onChange={(e) => setSlots(e.target.checked ? [...slots, i] : slots.filter((x) => x !== i))} />
                {t(`day.full.${s.day}`)} {pad(s.start.hour)}:{pad(s.start.min)}–{pad(s.end.hour)}:{pad(s.end.min)}
              </label>
            ))}
        </>
      )}

      <label>{t("st.fromDate")}</label>
      <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      <div className="ap-hint">{t("st.assignmentHint")}</div>
    </Dialog>
  );
}

// ------------------------------------------------------------ manual hours

export function ManualHoursDialog({ month, onSave, onClose }: { month: string; onSave: (h: StaffManualHours) => Promise<void>; onClose: () => void }) {
  const { t } = useLang();
  // default to today when it falls in the viewed month, else the 1st of that month
  const [date, setDate] = useState(today().startsWith(month) ? today() : `${month}-01`);
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await onSave({ id: Date.now().toString(), date, hours: Number(hours), note: note.trim() || undefined });
    } catch (err) {
      console.error("Failed to save hours:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("st.addManualHours")} onClose={onClose} onSave={save} disabled={!date || !(Number(hours) > 0) || saving}>
      <label>{t("ap.date")}</label>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <label>{t("st.hoursLabel")}</label>
      <input type="number" step="0.25" min="0" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
      <label>{t("ap.docNote")}</label>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("st.manualNoteHint")} />
      <div className="ap-hint">{t("st.manualHint")}</div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- document

export function StaffDocumentDialog({ doc, onSave, onClose }: { doc: Partial<StaffDocument>; onSave: (d: StaffDocument) => Promise<void>; onClose: () => void }) {
  const { t } = useLang();
  const [type, setType] = useState<StaffDocumentType>(doc.type ?? "contract");
  const [title, setTitle] = useState(doc.title ?? "");
  const [signedAt, setSignedAt] = useState(doc.signedAt ?? today());
  const [expiresAt, setExpiresAt] = useState(doc.expiresAt ?? "");
  const [note, setNote] = useState(doc.note ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await onSave({
        id: doc.id ?? Date.now().toString(),
        type,
        title: title.trim() || undefined,
        signedAt: signedAt || undefined,
        expiresAt: expiresAt || undefined,
        note: note.trim() || undefined,
      });
    } catch (err) {
      console.error("Failed to save document:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={doc.id ? t("ap.editDoc") : t("ap.addDoc")} onClose={onClose} onSave={save} disabled={saving}>
      <label>{t("ap.docType")}</label>
      <select value={type} onChange={(e) => setType(e.target.value as StaffDocumentType)}>
        {STAFF_DOC_TYPES.map((k) => (
          <option key={k} value={k}>
            {t(`st.doc.${k}`)}
          </option>
        ))}
      </select>

      <label>{t("st.docTitle")}</label>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("st.docTitleHint")} />

      <div className="ap-form-row">
        <div>
          <label>{t("ap.docSigned")}</label>
          <input type="date" value={signedAt} onChange={(e) => setSignedAt(e.target.value)} />
        </div>
        <div>
          <label>{t("ap.docExpires")}</label>
          <input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </div>
      </div>

      <label>{t("ap.docNote")}</label>
      <input value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="ap-hint">{t("ap.docNoFiles")}</div>
    </Dialog>
  );
}
