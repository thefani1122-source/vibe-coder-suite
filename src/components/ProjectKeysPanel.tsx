import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  ApiError,
  addProjectKey,
  deleteProjectKey,
  listProjectKeys,
  updateProjectKey,
  type ProjectKey,
} from "@/lib/api";

/**
 * The keys a project's own tools may use.
 *
 * Why this panel exists. The builder can write a small tool for itself when a
 * job needs an API no built-in tool covers — the alternative being to tell the
 * user to go and connect, and pay for, a third-party integration. Such a tool
 * declares the HOST it may reach and the NAME of a credential, never a value,
 * and the build stops for the user's approval before it runs. All of that was
 * already true on the server; what was missing was any way for the user to put
 * a key where the tool could find it, so a tool that declared one could only
 * ever report it as missing.
 *
 * Two deliberate properties, both of which come from the server and are simply
 * not undone here:
 *
 *   - A stored value is never readable again. The list endpoint returns key
 *     names and dates only, so this panel CANNOT show a value — not even to
 *     the person who typed it. Replacing one means typing the new one.
 *   - A key is entered here and nowhere else. The builder is told never to ask
 *     for a credential in the chat, and this is the field that makes that
 *     instruction followable.
 */

const KEY_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
/** Matches the server's own limits, so a rejection is explained before the request. */
const MAX_KEY_CHARS = 200;
const MAX_VALUE_CHARS = 32_768;

/** The server's rule, in the words a person can act on. */
function keyRejectionReason(key: string): string | null {
  if (key.length === 0) return null;
  if (key.length > MAX_KEY_CHARS) return `Name is too long (max ${MAX_KEY_CHARS}).`;
  if (!KEY_PATTERN.test(key))
    return "Use capitals, digits and underscores, starting with a letter or underscore — e.g. WEATHER_API_KEY.";
  return null;
}

function formatAdded(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString();
}

export function ProjectKeysPanel({
  projectId,
  onClose,
  onCountChange,
}: {
  projectId: string;
  onClose: () => void;
  /** Lets the header show that this project has keys without re-fetching. */
  onCountChange?: (count: number) => void;
}) {
  const [keys, setKeys] = useState<ProjectKey[] | null>(null);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  /** Set only after the server has said this name already exists. */
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  const load = useCallback(async () => {
    const rows = await listProjectKeys(projectId).catch(() => null);
    if (rows) {
      setKeys(rows);
      onCountChange?.(rows.length);
    } else {
      // An empty list and a failed read are different things, and showing
      // "no keys yet" for a failed read would invite entering a key twice.
      setKeys(null);
    }
  }, [projectId, onCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const trimmedName = name.trim().toUpperCase();
  const reason = keyRejectionReason(trimmedName);
  const canSave =
    !saving &&
    trimmedName.length > 0 &&
    reason === null &&
    value.length > 0 &&
    value.length <= MAX_VALUE_CHARS;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      // A name that already exists is not an error to shout about — it is
      // almost always someone rotating a key. The first attempt adds; if the
      // server says it exists, the button turns into an explicit replace, so
      // an existing value is never overwritten without being asked for.
      if (replaceTarget === trimmedName) {
        await updateProjectKey(projectId, trimmedName, value);
      } else {
        await addProjectKey(projectId, trimmedName, value);
      }
      // Cleared immediately, and before anything else can go wrong: the value
      // has no reason to stay in a React state tree once it is stored.
      setValue("");
      setName("");
      setReplaceTarget(null);
      // The backend restarts the preview so the running app actually reads the
      // new value — saying only "stored" was how a stored-and-ignored key read
      // as a working one.
      toast(`${trimmedName} stored — restarting the preview so your app can use it`);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setReplaceTarget(trimmedName);
        toast(`${trimmedName} already exists — press again to replace its value.`);
      } else {
        const message = err instanceof Error ? err.message : "Could not store that key.";
        toast(message);
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async (key: string) => {
    setRemoving(key);
    try {
      await deleteProjectKey(projectId, key);
      toast(`${key} deleted — restarting the preview without it`);
      await load();
    } finally {
      setRemoving(null);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-label="Keys your project's tools may use"
        className="fixed left-3 top-14 z-50 w-[320px] rounded-xl border border-white/[0.10] bg-[#0d0d14] p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
            Project Keys
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close project keys"
            className="text-white/30 transition hover:text-white/70"
          >
            <X size={13} />
          </button>
        </div>

        <p className="mb-3 text-[11px] leading-relaxed text-white/45">
          A key stored here is given only to a tool you have approved, and only on the host that
          tool declared. Never type a key into the chat.
        </p>

        {/* ── Existing keys ─────────────────────────────────────────── */}
        <div className="mb-3 space-y-1">
          {keys === null && (
            <p className="text-[11px] text-white/30">Could not read this project's keys.</p>
          )}
          {keys?.length === 0 && <p className="text-[11px] text-white/30">No keys yet.</p>}
          {keys?.map((k) => (
            <div
              key={k.key}
              className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <p className="truncate font-mono text-[11px] text-white/80">{k.key}</p>
                <p className="text-[10px] text-white/30">
                  stored{formatAdded(k.createdAt) ? ` · ${formatAdded(k.createdAt)}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void remove(k.key)}
                disabled={removing === k.key}
                aria-label={`Delete ${k.key}`}
                className="shrink-0 text-white/25 transition hover:text-rose-400 disabled:opacity-40"
              >
                {removing === k.key ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ))}
        </div>

        {/* ── Add one ───────────────────────────────────────────────── */}
        <div className="space-y-2 border-t border-white/[0.07] pt-3">
          <div>
            <label htmlFor="pk-name" className="mb-1 block text-[11px] text-white/50">
              Name
            </label>
            <input
              id="pk-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="WEATHER_API_KEY"
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 font-mono text-xs uppercase text-white/80 placeholder:text-white/25 focus:border-orange-500/40 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="pk-value" className="mb-1 block text-[11px] text-white/50">
              Value
            </label>
            <input
              id="pk-value"
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Paste it here, not in the chat"
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 font-mono text-xs text-white/80 placeholder:text-white/25 focus:border-orange-500/40 focus:outline-none"
            />
          </div>

          {reason && <p className="text-[10px] text-amber-400/80">{reason}</p>}

          <button
            type="button"
            onClick={() => void save()}
            disabled={!canSave}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Storing…
              </>
            ) : replaceTarget === trimmedName ? (
              <>
                <KeyRound className="h-3.5 w-3.5" /> Replace value of {replaceTarget}
              </>
            ) : (
              <>
                <KeyRound className="h-3.5 w-3.5" /> Store key
              </>
            )}
          </button>
        </div>

        <p className="mt-3 text-[10px] leading-relaxed text-white/25">
          Encrypted before it is stored, and never shown again — not even here. Entering an existing
          name asks before it replaces that value. Saving one restarts the preview, because a running
          app only reads its environment at startup.
        </p>
      </div>
    </>
  );
}
