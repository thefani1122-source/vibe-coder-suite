import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Loader2, Rocket, ShieldAlert } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Publish — the user's own door to deploy.
 *
 * This button used to be `toast("Deploy to Vercel coming soon")` while a real,
 * security-gated Vercel deploy already existed in the backend; the only way to
 * reach it was to ask the agent in chat. That is the gap this closes.
 *
 * The rule this panel follows, and the reason it is not just a button: a deploy
 * has FOUR honest outcomes and three of them are not "done".
 *
 *   live            — Vercel said READY and the URL answered
 *   not answering   — a URL exists, the app does not serve
 *   refused         — nothing was sent (no files, no account, security)
 *   unknown         — we could not read enough to say
 *
 * So the panel never shows a URL without saying whether it was verified, and
 * it never turns "could not read the project" into "the project is empty".
 */

type Readiness = {
  projectName: string;
  /** null means storage could not be read — NOT that the project is empty. */
  fileCount: number | null;
  vercelConnected: boolean;
  deployInProgress: boolean;
  lastDeploy: LastDeploy | null;
};

type LastDeploy = {
  ok: boolean;
  url?: string | null;
  state?: string | null;
  shape?: string;
  /** Absent means the smoke checks never ran, which is not the same as failing. */
  smokeOk?: boolean;
  at: string;
  error?: string | null;
};

type DeployResult = {
  ok: boolean;
  url: string | null;
  state: string | null;
  smoke: { ok: boolean; checks: { name: string; passed: boolean }[] } | null;
  lines: string[];
  lastDeploy: LastDeploy;
};

function when(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const mins = Math.round((Date.now() - then) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function PublishButton({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState<Readiness | null>(null);
  const [readyError, setReadyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeployResult | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const load = useCallback(async () => {
    setReadyError(null);
    try {
      setReady(await api<Readiness>(`/api/projects/${projectId}/deploy`, { silent: true }));
    } catch (error) {
      // Stated plainly rather than guessed at. A readiness call that failed
      // tells us nothing about whether the project could deploy.
      setReady(null);
      setReadyError(
        error instanceof ApiError
          ? `Couldn't check whether this project is ready to publish (${error.status}).`
          : "Couldn't reach the server to check whether this project is ready to publish.",
      );
    }
  }, [projectId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const publish = async () => {
    setBusy(true);
    setResult(null);
    setRefusal(null);
    try {
      // A deploy builds on Vercel and then the URL is checked, so this is
      // minutes, not milliseconds. No toast — the panel stays open and says so.
      setResult(
        await api<DeployResult>(`/api/projects/${projectId}/deploy`, {
          method: "POST",
          silent: true,
        }),
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        // 409 is a refusal, and its message is already the user-facing wording
        // from the backend's one deploy sequence. Shown verbatim so the button
        // and the chat agent never explain the same block differently.
        const data = error.data as { error?: { message?: string } } | undefined;
        setRefusal(data?.error?.message ?? error.message);
      } else {
        setRefusal(
          error instanceof ApiError
            ? `The publish request didn't go through (${error.status}). Nothing was deployed.`
            : "Couldn't reach the server. Nothing was deployed.",
        );
      }
    } finally {
      setBusy(false);
      void load();
    }
  };

  const nothingToPublish = ready?.fileCount === 0;
  const canPublish = ready !== null && ready.vercelConnected && ready.fileCount !== 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-lg bg-orange-500 px-3.5 text-xs font-semibold text-white transition hover:bg-orange-400 active:bg-orange-600"
          title="Publish this app to your own Vercel"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Rocket className="h-3.5 w-3.5" />
          )}
          Publish
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-[360px] border-white/10 bg-[#0e0e0e] p-4 text-white">
        <div className="mb-3">
          <h3 className="text-sm font-semibold">Publish to your Vercel</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-white/50">
            It goes to your own Vercel account, not Lampcode's — you keep the project and the
            domain.
          </p>
        </div>

        {readyError !== null && (
          <p className="mb-3 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
            {readyError}
          </p>
        )}

        {/* Why the button is unavailable, said before it is pressed. */}
        {ready !== null && !ready.vercelConnected && (
          <div className="mb-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5">
            <p className="text-[11px] text-white/70">
              No Vercel account is connected yet, so there is nowhere to publish to.
            </p>
            <Link
              to="/mcp"
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-orange-400 hover:text-orange-300"
            >
              Connect Vercel <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        )}

        {nothingToPublish && (
          <p className="mb-3 text-[11px] text-white/60">
            There is nothing to publish yet — build the app first.
          </p>
        )}

        {/* An unreadable bucket is not an empty project, and is not reported as one. */}
        {ready?.fileCount === null && readyError === null && (
          <p className="mb-3 text-[11px] text-white/60">
            Lampcode couldn't read this project's files, so it doesn't know whether there is
            anything to publish. Publishing will say for certain.
          </p>
        )}

        {ready !== null && ready.fileCount !== null && ready.fileCount > 0 && (
          <p className="mb-3 text-[11px] text-white/45">
            {ready.fileCount} file{ready.fileCount === 1 ? "" : "s"} ready.
          </p>
        )}

        <button
          onClick={() => void publish()}
          disabled={busy || !canPublish || ready?.deployInProgress === true}
          className={cn(
            "inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-orange-500 text-xs font-semibold text-white transition",
            "hover:bg-orange-400 active:bg-orange-600",
            "disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-white/35",
          )}
        >
          {busy ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Building and checking the URL…
            </>
          ) : (
            "Publish now"
          )}
        </button>
        {busy && (
          <p className="mt-2 text-[11px] text-white/45">
            This takes a minute or two: Vercel builds the app, then Lampcode checks that the live
            URL actually answers before calling it published.
          </p>
        )}

        {refusal !== null && (
          <div className="mt-3 flex gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2.5">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <p className="whitespace-pre-line text-[11px] leading-relaxed text-amber-200">
              {refusal}
            </p>
          </div>
        )}

        {result !== null && (
          <div
            className={cn(
              "mt-3 rounded-lg border px-3 py-2.5",
              result.ok
                ? "border-emerald-500/20 bg-emerald-500/10"
                : "border-amber-500/20 bg-amber-500/10",
            )}
          >
            {result.lines.map((line, i) => (
              <p
                key={i}
                className={cn(
                  "text-[11px] leading-relaxed",
                  result.ok ? "text-emerald-200" : "text-amber-200",
                )}
              >
                {line}
              </p>
            ))}
            {result.url !== null && (
              <a
                href={result.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-white hover:underline"
              >
                Open it <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {/* Named, not counted: "2 checks failed" is not something a user can act on. */}
            {result.smoke !== null && !result.smoke.ok && (
              <p className="mt-1.5 text-[11px] text-amber-300/80">
                Didn't respond:{" "}
                {result.smoke.checks
                  .filter((c) => !c.passed)
                  .map((c) => c.name)
                  .join(", ")}
              </p>
            )}
          </div>
        )}

        {/* The previous deploy, so a reload does not lose the URL. */}
        {result === null && ready?.lastDeploy != null && (
          <div className="mt-3 border-t border-white/[0.07] pt-3">
            <p className="text-[10px] uppercase tracking-[0.14em] text-white/35">Last published</p>
            <p className="mt-1 text-[11px] text-white/60">
              {ready.lastDeploy.ok
                ? "Verified live"
                : ready.lastDeploy.url
                  ? "Deployed, but the URL didn't answer"
                  : "Didn't go through"}
              {" · "}
              {when(ready.lastDeploy.at)}
            </p>
            {ready.lastDeploy.url && (
              <a
                href={ready.lastDeploy.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 break-all text-[11px] text-orange-400 hover:text-orange-300"
              >
                {ready.lastDeploy.url} <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
