import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Github, Upload, Loader2, FolderUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ACCEPTED_ARCHIVE_EXTENSIONS,
  archiveRejectionReason,
  createProject,
  parseGitHubUrl,
  startAnalysis,
  uploadProjectArchive,
} from "@/lib/api";

/**
 * Bring code that already exists into Lampcode.
 *
 * Until this existed the product could only analyse what it had just written
 * itself, which left the whole repository-ingestion engine in the backend
 * reachable by nobody: three doors, and no handle on any of them.
 *
 * The two paths look alike and are not, and the difference is worth stating
 * because it decides what this component does.
 *
 *   A GITHUB URL is fetched by the SERVER, inside an agent turn, because that
 *   is where the files have somewhere to go — a turn's analysis set. An HTTP
 *   request has no turn. So this does not post a repository anywhere: it
 *   creates the project and opens the workspace with a first message asking
 *   the assistant to look at that repository, and the assistant's own
 *   `ingest_repo` tool does the fetching. A private repository works through
 *   the user's connected GitHub account, which the server already holds.
 *
 *   AN ARCHIVE is bytes on the user's machine, so nothing can see them until
 *   they are uploaded. That is the one HTTP route, and it is why this path has
 *   an upload step and the other does not.
 *
 * Both end in the same place: the workspace, running the one turn that reads
 * the code and reports back. That turn is sent through the same
 * `/api/build/fast` entry the composer uses, and it is NOT a build: the
 * backend classifies intent on arrival, and a request to explain code and find
 * its bugs is a `query` — the cheap path, with `ingest_repo` available to it.
 * The prompt says "do not change anything yet" for the same reason, because an
 * assistant told to improve an unfamiliar codebase starts editing it.
 */

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

type Busy = null | "url" | "upload";

/** The first message the workspace sends. Written as a request for
 *  UNDERSTANDING rather than for changes: a user importing a repository wants
 *  to know what is in it before anything touches it, and an assistant told to
 *  "improve" an unfamiliar codebase will start editing. */
function firstMessageFor(label: string): string {
  return (
    `Analyse ${label}. Load it with ingest_repo, then tell me: what this codebase is for and ` +
    `what problem it solves, how it is structured, and anything you find that looks wrong — ` +
    `bugs, security gaps, dead code, wiring that does not connect. Do not change anything yet.`
  );
}

export function ImportProjectDialog({ open, onOpenChange }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const parsed = parseGitHubUrl(url);
  const urlLooksWrong = url.trim().length > 0 && parsed === null;

  /**
   * Start the analysis turn and open the workspace on it.
   *
   * The sessionStorage write is not incidental: the workspace renders the
   * first chat bubble from `prompt:{sessionId}`, so without it the transcript
   * opens with the assistant replying to nothing. This is the same contract
   * `PromptComposer` follows, and the one place it is written down is here and
   * there.
   */
  const openWorkspace = async (projectId: string, message: string): Promise<void> => {
    const sessionId = await startAnalysis(projectId, message);
    if (typeof window !== "undefined" && sessionId) {
      try {
        window.sessionStorage.setItem(`prompt:${sessionId}`, message);
      } catch {
        /* private mode or quota — the bubble is cosmetic */
      }
    }
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
    navigate({
      to: "/workspace/$projectId",
      params: { projectId },
      search: { sessionId, mode: "fast" },
    });
  };

  const importFromUrl = async (): Promise<void> => {
    if (parsed === null || busy !== null) return;
    setBusy("url");
    try {
      const label = `${parsed.owner}/${parsed.repo}${parsed.ref ? ` at ${parsed.ref}` : ""}`;
      const project = await createProject(parsed.repo, `Imported from github.com/${label}`);
      await openWorkspace(project.id, firstMessageFor(`the GitHub repository ${label}`));
    } catch {
      // `api()` has already shown the server's own message; adding a second
      // toast here would stack two explanations of one failure.
    } finally {
      setBusy(null);
    }
  };

  const importFromFile = async (file: File): Promise<void> => {
    if (busy !== null) return;
    // Checked here as well as on the server so a 70 MB file is refused before
    // it is uploaded rather than after, and the reason names the usual cause.
    const rejection = archiveRejectionReason(file);
    if (rejection !== null) {
      toast.error(rejection);
      return;
    }
    setBusy("upload");
    let created: string | null = null;
    try {
      const name = file.name.replace(/\.(zip|tar|tar\.gz|tgz)$/i, "") || "Imported project";
      const project = await createProject(name, `Imported from ${file.name}`);
      created = project.id;
      const result = await uploadProjectArchive(project.id, file);
      if (result.refusedCount > 0) {
        // Named, not counted. A member refused for trying to escape the
        // destination is something the uploader should get to see.
        toast.warning(
          `${result.written} files extracted; ${result.refusedCount} refused as unsafe` +
            (result.refused.length > 0 ? `: ${result.refused.slice(0, 3).join(", ")}` : ""),
        );
      } else {
        toast.success(`${result.written} files extracted.`);
      }
      await openWorkspace(
        project.id,
        firstMessageFor(`the project I just uploaded (${file.name})`),
      );
    } catch {
      // The project row exists but holds nothing. Saying so is better than
      // leaving an empty project in the list with no explanation — and better
      // than deleting it silently, which would also throw away the id the user
      // may want to retry into.
      if (created !== null) {
        toast.error("The project was created but the archive could not be extracted into it.");
      }
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy === null) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import existing code</DialogTitle>
          <DialogDescription>
            Bring a project you already have. The assistant reads it, explains what it is for and
            reports what looks wrong — bugs, security gaps, wiring that does not connect. It changes
            nothing: this is a review, not a build.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pt-1">
          <div className="space-y-2">
            <label
              htmlFor="import-repo-url"
              className="flex items-center gap-2 text-sm font-medium"
            >
              <Github className="h-4 w-4" /> From GitHub
            </label>
            <div className="flex gap-2">
              <Input
                id="import-repo-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void importFromUrl();
                }}
                placeholder="https://github.com/owner/repo"
                autoComplete="off"
                spellCheck={false}
                disabled={busy !== null}
                aria-invalid={urlLooksWrong}
              />
              <Button
                onClick={() => void importFromUrl()}
                disabled={parsed === null || busy !== null}
              >
                {busy === "url" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Import"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {urlLooksWrong
                ? "That is not a GitHub repository URL. GitLab and Bitbucket are not supported yet — download the repository and upload it as an archive below."
                : "Public repositories work as they are. For a private one, connect your GitHub account in Settings first."}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <span className="text-xs uppercase tracking-wide text-muted-foreground">or</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <div className="space-y-2">
            <span className="flex items-center gap-2 text-sm font-medium">
              <FolderUp className="h-4 w-4" /> Upload an archive
            </span>
            <input
              ref={fileInput}
              type="file"
              className="sr-only"
              accept={ACCEPTED_ARCHIVE_EXTENSIONS.join(",")}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importFromFile(file);
              }}
            />
            <Button
              variant="outline"
              className="w-full"
              onClick={() => fileInput.current?.click()}
              disabled={busy !== null}
            >
              {busy === "upload" ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Extracting…
                </>
              ) : (
                <>
                  <Upload className="mr-2 h-4 w-4" /> Choose a .zip or .tar.gz
                </>
              )}
            </Button>
            <p className="text-xs text-muted-foreground">
              For code that is not on GitHub. Delete <code>node_modules</code> and <code>.git</code>{" "}
              before zipping — they are skipped anyway and they are almost all of the size. Up to 64
              MB.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
