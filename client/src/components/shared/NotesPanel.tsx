import { Spinner } from "./Spinner";
import { useState, useEffect, useCallback } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2, X } from "lucide-react";
import type { Note, NoteTargetType, NoteCategory } from "@/shared/types/note";
import {
  getNotesByTarget,
  createNote as apiCreateNote,
  deleteNote as apiDeleteNote,
} from "@/api/notes";
import { useLang } from "@/i18n/LanguageContext";
import "./NotesPanel.css";

interface NotesPanelProps {
  targetType: NoteTargetType;
  targetId: string;
  maxNotes?: number;
  collapsible?: boolean;
  onNoteAdded?: (note: Note) => void;
  onNoteDeleted?: (noteId: string) => void;
}

const CATEGORIES: NoteCategory[] = [
  "Technical",
  "Injury",
  "Next-Session-Focus",
  "General",
  "Athlete",
  "Group",
  "Check-In",
  "Other",
];

// category -> design token tone
const TONE: Record<NoteCategory, string> = {
  Technical: "accent",
  Injury: "bad",
  "Next-Session-Focus": "warn",
  General: "dim",
  Athlete: "accent",
  Group: "ok",
  "Check-In": "warn",
  Other: "dim",
};

export default function NotesPanel({
  targetType,
  targetId,
  maxNotes = 10,
  collapsible = true,
  onNoteAdded,
  onNoteDeleted,
}: NotesPanelProps) {
  const { t, lang } = useLang();
  const [notes, setNotes] = useState<Note[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(!collapsible);
  const [showForm, setShowForm] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    title: "",
    description: "",
    category: "General" as NoteCategory,
    flagForWorkoutSelection: false,
  });

  useEffect(() => {
    const loadNotes = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const fetchedNotes = await getNotesByTarget(targetType, targetId);
        setNotes(fetchedNotes.slice(0, maxNotes));
      } catch (err) {
        setError(t("notes.loadFailed"));
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    };

    loadNotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetType, targetId, maxNotes]);

  const handleAddNote = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();

      if (!formData.title.trim() || !formData.description.trim()) {
        setError(t("notes.required"));
        return;
      }

      setIsLoading(true);
      setError(null);

      try {
        const newNote = await apiCreateNote({
          title: formData.title,
          description: formData.description,
          category: formData.category,
          targetType,
          targetId,
          flagForWorkoutSelection: formData.flagForWorkoutSelection,
        });

        setNotes((prev) => [newNote, ...prev].slice(0, maxNotes));
        setFormData({ title: "", description: "", category: "General", flagForWorkoutSelection: false });
        setShowForm(false);
        onNoteAdded?.(newNote);
      } catch (err) {
        setError(t("notes.addFailed"));
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [formData, targetType, targetId, maxNotes, onNoteAdded]
  );

  const handleDeleteNote = useCallback(
    async (noteId: string) => {
      setIsLoading(true);
      setError(null);

      try {
        await apiDeleteNote(noteId);
        setNotes((prev) => prev.filter((n) => n.id !== noteId));
        onNoteDeleted?.(noteId);
      } catch (err) {
        setError(t("notes.deleteFailed"));
        console.error(err);
      } finally {
        setIsLoading(false);
        setConfirmId(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onNoteDeleted]
  );

  return (
    <section className="np">
      <div className="np-head">
        <div className="np-title">
          <h3>{t("notes.title")}</h3>
          <span className="np-count">{notes.length}</span>
        </div>

        <div className="np-head-actions">
          {isExpanded && (
            <button
              className="np-icon-btn accent"
              onClick={() => setShowForm(true)}
              disabled={isLoading}
              title={t("notes.add")}
              aria-label={t("notes.add")}
            >
              <Plus size={18} />
            </button>
          )}
          {collapsible && (
            <button
              className="np-icon-btn"
              onClick={() => setIsExpanded(!isExpanded)}
              aria-label={isExpanded ? t("notes.collapse") : t("notes.expand")}
            >
              {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="np-body">
          {error && <div className="np-error">{error}</div>}

          {isLoading && !notes.length ? (
            <div className="np-empty"><Spinner label={t("notes.loading")} /></div>
          ) : notes.length === 0 ? (
            <div className="np-empty">{t("notes.empty")}</div>
          ) : (
            <div className="np-list">
              {notes.map((note) => (
                <div key={note.id} className="np-note">
                  <div className="np-note-head">
                    <span className={`np-badge ${TONE[note.category] ?? "dim"}`}>{t(`notes.cat.${note.category}`)}</span>
                    <span className="np-date">
                      {new Date(note.createdAt).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" })}
                    </span>

                    {confirmId === note.id ? (
                      <span className="np-confirm">
                        <button className="np-confirm-yes" onClick={() => handleDeleteNote(note.id)} disabled={isLoading}>
                          {t("notes.confirmDelete")}
                        </button>
                        <button className="np-confirm-no" onClick={() => setConfirmId(null)}>
                          {t("groups.cancel")}
                        </button>
                      </span>
                    ) : (
                      <button
                        className="np-icon-btn np-delete"
                        onClick={() => setConfirmId(note.id)}
                        title={t("notes.delete")}
                        aria-label={t("notes.delete")}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>

                  <div className="np-note-title">{note.title}</div>
                  <p className="np-note-text">{note.description}</p>

                  {note.flagForWorkoutSelection && <div className="np-flagged">{t("notes.flagged")}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showForm && (
        <div className="np-modal-bg" onClick={() => setShowForm(false)}>
          <div className="np-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="np-modal-head">
              <h3>{t("notes.add")}</h3>
              <button className="np-icon-btn" onClick={() => setShowForm(false)} aria-label={t("groups.cancel")}>
                <X size={18} />
              </button>
            </div>
              <form className="np-form" onSubmit={handleAddNote}>
                <input
                  type="text"
                  placeholder={t("notes.titlePlaceholder")}
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  disabled={isLoading}
                  required
                />

                <select
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value as NoteCategory })}
                  disabled={isLoading}
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {t(`notes.cat.${cat}`)}
                    </option>
                  ))}
                </select>

                <textarea
                  placeholder={t("notes.detailsPlaceholder")}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  disabled={isLoading}
                  rows={3}
                  required
                />

                <label className="np-check">
                  <input
                    type="checkbox"
                    checked={formData.flagForWorkoutSelection}
                    onChange={(e) => setFormData({ ...formData, flagForWorkoutSelection: e.target.checked })}
                    disabled={isLoading}
                  />
                  {t("notes.flag")}
                </label>

                <button type="submit" className="np-submit" disabled={isLoading}>
                  {isLoading ? t("notes.saving") : t("notes.save")}
                </button>
              </form>
          </div>
        </div>
      )}
    </section>
  );
}
