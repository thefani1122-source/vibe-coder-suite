import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiPost } from "@/lib/api";
import { MAX_APP_DESCRIPTION, type BusinessContext } from "@/lib/business-context";

/**
 * The panel that edits the project's business context.
 *
 * This is not decoration. The backend has carried the whole feature for a
 * while — `projects.business_context`, a Zod-validated
 * `POST /api/projects/:id/business-context` with an audit entry, and
 * `prompt-builder` injecting it into every build as a `## Business Context`
 * section — and nothing in the app could ever fill it in, so every project
 * built with an empty one.
 */
function ContextToggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      aria-pressed={value}
      className="flex flex-1 items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[11px] text-white/60 transition hover:bg-white/[0.06]"
    >
      <span>{label}</span>
      <span
        className={cn(
          "relative ml-2 h-4 w-7 shrink-0 rounded-full transition-colors",
          value ? "bg-orange-500" : "bg-white/20",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-transform",
            value ? "translate-x-3.5" : "translate-x-0.5",
          )}
        />
      </span>
    </button>
  );
}

const SELECT_CLASS =
  "w-full rounded-lg border border-white/[0.08] bg-[#0f0f16] px-3 py-2 text-xs text-white/80 focus:border-orange-500/40 focus:outline-none";

export function BusinessContextPanel({
  projectId,
  initial,
  onClose,
  onSaved,
}: {
  projectId: string;
  initial: BusinessContext;
  onClose: () => void;
  /** Called on every keystroke so the header's "filled" marker stays live;
   *  the network write is debounced separately below. */
  onSaved: (ctx: BusinessContext) => void;
}) {
  const [ctx, setCtx] = useState<BusinessContext>(initial);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The newest value not yet written. Held in a ref so the unmount cleanup
   *  can flush it without re-running on every keystroke. */
  const pendingRef = useRef<BusinessContext | null>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  // Closing the panel within the debounce window must not throw the last
  // keystrokes away: flush instead of only clearing the timer.
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      const pending = pendingRef.current;
      if (!pending) return;
      pendingRef.current = null;
      void apiPost(`/api/projects/${projectId}/business-context`, pending).catch(() => {
        // api() already surfaces the error; there is no component left to tell.
      });
    };
  }, [projectId]);

  const handleChange = (patch: Partial<BusinessContext>) => {
    const next = { ...ctx, ...patch };
    setCtx(next);
    onSaved(next);
    pendingRef.current = next;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      pendingRef.current = null;
      try {
        await apiPost(`/api/projects/${projectId}/business-context`, next);
        toast.success("✓ Context saved", { duration: 1500 });
      } catch {
        // api() already shows an error toast.
      }
    }, 1000);
  };

  return (
    <>
      <div className="fixed inset-0 z-40" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-label="AI project context"
        className="fixed left-3 top-14 z-50 w-[300px] rounded-xl border border-white/[0.10] bg-[#0d0d14] p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
            AI Project Context
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close project context"
            className="text-white/30 transition hover:text-white/70"
          >
            <X size={13} />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="bc-app-description" className="mb-1 block text-[11px] text-white/50">
              What does your app do?
            </label>
            <textarea
              id="bc-app-description"
              rows={2}
              maxLength={MAX_APP_DESCRIPTION}
              value={ctx.appDescription ?? ""}
              onChange={(e) => handleChange({ appDescription: e.target.value || undefined })}
              placeholder="e.g. A project management tool for remote teams"
              className="w-full resize-none rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-xs text-white/80 placeholder:text-white/25 focus:border-orange-500/40 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bc-user-type" className="mb-1 block text-[11px] text-white/50">
              Who are your users?
            </label>
            <select
              id="bc-user-type"
              value={ctx.userType ?? ""}
              onChange={(e) => handleChange({ userType: e.target.value || undefined })}
              className={SELECT_CLASS}
            >
              <option value="">Select...</option>
              <option value="Consumers">Consumers</option>
              <option value="Businesses">Businesses</option>
              <option value="Internal Team">Internal Team</option>
              <option value="Marketplace">Marketplace</option>
            </select>
          </div>

          <div>
            <label htmlFor="bc-industry" className="mb-1 block text-[11px] text-white/50">
              Industry?
            </label>
            <select
              id="bc-industry"
              value={ctx.industry ?? ""}
              onChange={(e) => handleChange({ industry: e.target.value || undefined })}
              className={SELECT_CLASS}
            >
              <option value="">Select...</option>
              <option value="SaaS">SaaS</option>
              <option value="Ecommerce">Ecommerce</option>
              <option value="Fintech">Fintech</option>
              <option value="Healthcare">Healthcare</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div className="flex gap-2">
            <ContextToggle
              label="Multi-tenant?"
              value={ctx.isMultiTenant ?? false}
              onChange={(v) => handleChange({ isMultiTenant: v })}
            />
            <ContextToggle
              label="Paid features?"
              value={ctx.hasPaidFeatures ?? false}
              onChange={(v) => handleChange({ hasPaidFeatures: v })}
            />
          </div>
        </div>

        <p className="mt-3 text-[10px] text-white/25">
          Saved automatically · helps the builder get the product right
        </p>
      </div>
    </>
  );
}
