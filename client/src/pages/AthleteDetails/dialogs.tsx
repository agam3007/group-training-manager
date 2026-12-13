import { useState } from "react";
import { X } from "lucide-react";
import type { AthleteDocument, AthleteDocumentType, AthleteMeasurement, Group } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";

export const DOC_TYPES: AthleteDocumentType[] = ["medical", "insurance", "media", "terms", "other"];

const today = () => new Date().toISOString().slice(0, 10);

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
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
        {children}
      </div>
    </div>
  );
}

function Actions({ onClose, onSave, disabled, saveLabel }: { onClose: () => void; onSave: () => void; disabled?: boolean; saveLabel?: string }) {
  const { t } = useLang();
  return (
    <div className="ap-modal-actions">
      <button className="ap-btn" onClick={onClose}>
        {t("groups.cancel")}
      </button>
      <button className="ap-btn primary" onClick={onSave} disabled={disabled}>
        {saveLabel ?? t("poolside.save")}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- transfer

export function TransferDialog({
  name,
  groups,
  currentIds,
  onTransfer,
  onClose,
}: {
  name: string;
  groups: Group[];
  currentIds: string[];
  onTransfer: (toGroupId: string | null, reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [target, setTarget] = useState<string>("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const go = async () => {
    setSaving(true);
    try {
      await onTransfer(target === "__independent" ? null : target, reason);
    } catch (err) {
      console.error("Failed to transfer athlete:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("ap.transferTitle").replace("{name}", name)} onClose={onClose}>
      <div className="ap-form">
        <label>{t("ap.transferTo")}</label>
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">{t("ap.pickGroup")}</option>
          {groups
            .filter((g) => !currentIds.includes(g.id))
            .map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          <option value="__independent">{t("ap.optionIndependent")}</option>
        </select>

        <label>{t("ap.transferReason")}</label>
        <input value={reason} onChange={(e) => setReason(e.target.value)} />

        <div className="ap-hint">{t("ap.transferHint")}</div>
      </div>
      <Actions onClose={onClose} onSave={go} disabled={!target || saving} saveLabel={t("ap.confirmTransfer")} />
    </Dialog>
  );
}

// ------------------------------------------------------------------- leave

export function LeaveDialog({
  name,
  onLeave,
  onClose,
}: {
  name: string;
  onLeave: (reason: string, date: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(today());
  const [saving, setSaving] = useState(false);

  const go = async () => {
    setSaving(true);
    try {
      await onLeave(reason.trim(), date);
    } catch (err) {
      console.error("Failed to mark athlete as left:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("ap.leaveTitle").replace("{name}", name)} onClose={onClose}>
      <div className="ap-form">
        <label>{t("ap.leaveReason")}</label>
        <input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />

        <label>{t("ap.leaveDate")}</label>
        <input type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />

        <div className="ap-hint">{t("ap.leaveHint")}</div>
      </div>
      <Actions onClose={onClose} onSave={go} disabled={!reason.trim() || !date || saving} saveLabel={t("ap.confirmLeave")} />
    </Dialog>
  );
}

// ------------------------------------------------------------- measurement

export function MeasurementDialog({ onSave, onClose }: { onSave: (m: AthleteMeasurement) => Promise<void>; onClose: () => void }) {
  const { t } = useLang();
  const [date, setDate] = useState(today());
  const [height, setHeight] = useState("");
  const [weight, setWeight] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await onSave({
        id: Date.now().toString(),
        date,
        height: height ? Number(height) : undefined,
        weight: weight ? Number(weight) : undefined,
      });
    } catch (err) {
      console.error("Failed to save measurement:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("ap.addMeasurement")} onClose={onClose}>
      <div className="ap-form">
        <label>{t("ap.date")}</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <div className="ap-form-row">
          <div>
            <label>{t("ap.height")}</label>
            <input type="number" inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} />
          </div>
          <div>
            <label>{t("ap.weight")}</label>
            <input type="number" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
          </div>
        </div>
      </div>
      <Actions onClose={onClose} onSave={save} disabled={(!height && !weight) || !date || saving} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- document

export function DocumentDialog({
  doc,
  onSave,
  onClose,
}: {
  doc: Partial<AthleteDocument>;
  onSave: (d: AthleteDocument) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [type, setType] = useState<AthleteDocumentType>(doc.type ?? "medical");
  const [signedAt, setSignedAt] = useState(doc.signedAt ?? today());
  const [expiresAt, setExpiresAt] = useState(doc.expiresAt ?? "");
  const [note, setNote] = useState(doc.note ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await onSave({ id: doc.id ?? Date.now().toString(), type, signedAt: signedAt || undefined, expiresAt: expiresAt || undefined, note: note.trim() || undefined });
    } catch (err) {
      console.error("Failed to save document:", err);
      setSaving(false);
    }
  };

  return (
    <Dialog title={doc.id ? t("ap.editDoc") : t("ap.addDoc")} onClose={onClose}>
      <div className="ap-form">
        <label>{t("ap.docType")}</label>
        <select value={type} onChange={(e) => setType(e.target.value as AthleteDocumentType)}>
          {DOC_TYPES.map((k) => (
            <option key={k} value={k}>
              {t(`ap.docType.${k}`)}
            </option>
          ))}
        </select>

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
      </div>
      <Actions onClose={onClose} onSave={save} disabled={saving} />
    </Dialog>
  );
}
