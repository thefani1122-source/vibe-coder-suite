import { createFileRoute } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  AlertTriangle,
  BookOpen,
  ExternalLink,
  FileCode2,
  Globe,
  History,
  KeyRound,
  Loader2,
  Package,
  Plug,
  Trash2,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";

export const Route = createFileRoute("/tools")({ component: ToolboxPage });

/**
 * What the user HAS: tools the agent wrote during their builds, and plugins
 * they installed.
 *
 * Two rules decide what this page is allowed to say, and both come from the
 * backend's shapes rather than from anything decided here.
 *
 * 1. `hosts: []` means the tool's manifest declares NO outbound network. That
 *    is a real, strong answer and it is shown as one. `hosts: null` means the
 *    manifest could not be read, so nobody declared anything — shown as a
 *    warning with the reason, never as "no network". A capability that was
 *    never established is not a capability denied.
 * 2. Plugin names, descriptions and publishers are text from somebody else's
 *    repository. They are rendered as text, never as markup, and a repository
 *    is only linked when the server passed an https URL through.
 */
type ToolItem = {
  id: string;
  slug: string;
  name: string;
  description: string;
  revision: number;
  enabled: boolean;
  files: string[];
  fingerprint: string;
  hosts: string[] | null;
  secrets: string[] | null;
  runtime: "node" | "python" | null;
  writes: "none" | "scratch" | null;
  manifestProblem: string | null;
  createdAt: string;
  updatedAt: string;
};

type PluginCapability = {
  kind: "skill" | "agent" | "command" | "mcp";
  id: string;
  name: string;
  description: string;
  path: string;
  resourcePaths?: string[];
};

type PluginItem = {
  id: string;
  pluginId: string;
  name: string;
  description: string;
  version: string;
  revision: number;
  publisher: string;
  license: string;
  repository: string | null;
  commit: string;
  enabled: boolean;
  capabilities: PluginCapability[];
  counts: Record<"skill" | "agent" | "command" | "mcp", number>;
  rollbackTo: string | null;
  installedAt: string;
  updatedAt: string;
};

const CAPABILITY_LABEL: Record<PluginCapability["kind"], string> = {
  skill: "skill",
  agent: "agent",
  command: "command",
  mcp: "MCP server template",
};

function ToolboxPage() {
  const [tools, setTools] = useState<ToolItem[]>([]);
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deletingTool, setDeletingTool] = useState<ToolItem | null>(null);
  const [uninstalling, setUninstalling] = useState<PluginItem | null>(null);
  const [openTool, setOpenTool] = useState<ToolItem | null>(null);
  const [openFiles, setOpenFiles] = useState<Record<string, string> | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiGet<{ tools: ToolItem[]; plugins: PluginItem[] }>("/api/inventory");
      setTools(data.tools ?? []);
      setPlugins(data.plugins ?? []);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleTool = async (tool: ToolItem, enabled: boolean) => {
    setBusyId(tool.id);
    try {
      await apiPatch(`/api/inventory/tools/${tool.id}`, { enabled });
      setTools((current) => current.map((t) => (t.id === tool.id ? { ...t, enabled } : t)));
      toast.success(
        enabled
          ? `${tool.name} is available to your builds again.`
          : `${tool.name} is off. Your builds will not use it until you turn it back on.`,
      );
    } catch {
      // The row keeps its previous state, so the switch snaps back.
    } finally {
      setBusyId(null);
    }
  };

  const removeTool = async () => {
    if (!deletingTool) return;
    const tool = deletingTool;
    setBusyId(tool.id);
    try {
      await apiDelete(`/api/inventory/tools/${tool.id}`);
      setTools((current) => current.filter((t) => t.id !== tool.id));
      toast.success(
        `${tool.name} deleted. The agent can write it again if a later build needs it.`,
      );
      setDeletingTool(null);
    } catch {
      // Keep the dialog open so the user can retry.
    } finally {
      setBusyId(null);
    }
  };

  const showFiles = async (tool: ToolItem) => {
    setOpenTool(tool);
    setOpenFiles(null);
    try {
      const data = await apiGet<{ tool: { files: Record<string, string> } }>(
        `/api/inventory/tools/${tool.id}`,
      );
      setOpenFiles(data.tool.files ?? {});
    } catch {
      setOpenFiles({});
    }
  };

  const pluginAction = async (
    plugin: PluginItem,
    action: "enable" | "disable" | "uninstall" | "rollback",
  ) => {
    setBusyId(plugin.id);
    try {
      await apiPost(`/api/inventory/plugins/${plugin.id}`, { action });
      if (action === "uninstall") {
        setPlugins((current) => current.filter((p) => p.id !== plugin.id));
        toast.success(
          `${plugin.name} uninstalled. Its capabilities will not appear in future builds.`,
        );
        setUninstalling(null);
      } else if (action === "rollback") {
        toast.success(`${plugin.name} rolled back to ${plugin.rollbackTo}.`);
        await refresh();
      } else {
        const enabled = action === "enable";
        setPlugins((current) => current.map((p) => (p.id === plugin.id ? { ...p, enabled } : p)));
        toast.success(
          enabled
            ? `${plugin.name} is enabled. Its capabilities are available to load.`
            : `${plugin.name} is disabled. Its capabilities will not be loaded into a build.`,
        );
      }
    } catch {
      // The server refused; the list is unchanged and the toast carried why.
    } finally {
      setBusyId(null);
    }
  };

  const enabledTools = tools.filter((t) => t.enabled).length;
  const enabledPlugins = plugins.filter((p) => p.enabled).length;

  return (
    <RequireAuth>
      <Shell>
        <div className="mx-auto max-w-6xl space-y-8">
          <div>
            <div className="flex items-center gap-2">
              <Wrench className="h-6 w-6 text-primary" />
              <h1 className="text-3xl font-bold tracking-tight">Toolbox</h1>
            </div>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Everything your builds can reach beyond the model itself: tools LampCode wrote and
              tested for you, and plugin packages you installed. Anything disabled here is not
              loaded into a build.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {tools.length} tool{tools.length === 1 ? "" : "s"} ({enabledTools} enabled) ·{" "}
              {plugins.length} plugin{plugins.length === 1 ? "" : "s"} ({enabledPlugins} enabled) ·{" "}
              <Link to="/skills" className="underline hover:text-foreground">
                Skills
              </Link>{" "}
              and{" "}
              <Link to="/mcp" className="underline hover:text-foreground">
                MCP connections
              </Link>{" "}
              have their own pages
            </p>
          </div>

          {loading ? (
            <div
              className="flex items-center justify-center py-16 text-muted-foreground"
              role="status"
              aria-label="Loading your toolbox"
            >
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : loadError ? (
            <div className="rounded-xl border border-dashed border-border px-6 py-16 text-center">
              <h2 className="text-lg font-semibold">Couldn't load your toolbox</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                Nothing has been removed. Check your connection and try again.
              </p>
              <Button className="mt-5" variant="outline" onClick={() => void refresh()}>
                Try again
              </Button>
            </div>
          ) : (
            <>
              <section className="space-y-4">
                <div className="flex items-center gap-2">
                  <FileCode2 className="h-5 w-5 text-primary" />
                  <h2 className="text-xl font-semibold tracking-tight">Tools LampCode built</h2>
                </div>
                <p className="max-w-3xl text-xs leading-relaxed text-muted-foreground">
                  When a build needs something repeatable that no tool covers, the agent writes one,
                  runs its self-test, and only keeps it if the test passes. A saved tool is then
                  available to every later build of yours. It runs in a sandbox with exactly the
                  network and secrets its manifest declares — shown on each card.
                </p>

                {tools.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
                    <Wrench className="mx-auto h-8 w-8 text-muted-foreground/60" />
                    <h3 className="mt-3 text-base font-semibold">No tools yet</h3>
                    <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                      You don't write these — the agent does, during a build, when a task needs one.
                      They appear here once a tool has passed its own test.
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {tools.map((tool) => (
                      <Card
                        key={tool.id}
                        className={
                          tool.enabled
                            ? "border-border/70 bg-card/70"
                            : "border-border/40 bg-card/30 opacity-75"
                        }
                      >
                        <CardHeader className="space-y-3 pb-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <CardTitle className="break-words text-base">{tool.name}</CardTitle>
                              <CardDescription className="mt-1 text-xs">
                                {tool.slug} · revision {tool.revision}
                                {tool.runtime ? ` · ${tool.runtime}` : ""}
                              </CardDescription>
                            </div>
                            <Badge variant={tool.enabled ? "default" : "secondary"}>
                              {tool.enabled ? "Enabled" : "Disabled"}
                            </Badge>
                          </div>
                          <p className="text-sm leading-relaxed text-muted-foreground">
                            {tool.description}
                          </p>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          {tool.manifestProblem ? (
                            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5">
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                              <p className="text-xs leading-relaxed text-amber-200">
                                What this tool may reach is unknown — {tool.manifestProblem}. Turn
                                it off unless you know what it does.
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-1.5 text-xs">
                              <div className="flex items-start gap-2 text-muted-foreground">
                                <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>
                                  {tool.hosts && tool.hosts.length > 0
                                    ? `Reaches ${tool.hosts.join(", ")}`
                                    : "No network access"}
                                </span>
                              </div>
                              <div className="flex items-start gap-2 text-muted-foreground">
                                <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>
                                  {tool.secrets && tool.secrets.length > 0
                                    ? `Uses your stored ${tool.secrets.join(", ")}`
                                    : "Uses none of your keys"}
                                </span>
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-between border-t border-border/50 pt-3">
                            <div className="flex items-center gap-2">
                              <Switch
                                checked={tool.enabled}
                                disabled={busyId === tool.id}
                                onCheckedChange={(enabled) => void toggleTool(tool, enabled)}
                                aria-label={`Enable ${tool.name}`}
                              />
                              <span className="text-xs text-muted-foreground">Use in builds</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-xs"
                                disabled={busyId === tool.id}
                                onClick={() => void showFiles(tool)}
                              >
                                {tool.files.length} file{tool.files.length === 1 ? "" : "s"}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={busyId === tool.id}
                                onClick={() => setDeletingTool(tool)}
                                aria-label={`Delete ${tool.name}`}
                              >
                                <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                              </Button>
                            </div>
                          </div>
                          <div className="flex justify-between text-[11px] text-muted-foreground">
                            <span>Verified build {tool.fingerprint}</span>
                            <span>Updated {new Date(tool.updatedAt).toLocaleDateString()}</span>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-4">
                <div className="flex items-center gap-2">
                  <Package className="h-5 w-5 text-primary" />
                  <h2 className="text-xl font-semibold tracking-tight">Installed plugins</h2>
                </div>
                <p className="max-w-3xl text-xs leading-relaxed text-muted-foreground">
                  A plugin is a package of reference material — skills, agent briefs, commands and
                  MCP server templates — installed from a GitHub repository. Its files are inert
                  text: nothing in a plugin runs, and an MCP entry is a template you still have to
                  connect. Names and descriptions below come from the plugin's own repository.
                </p>

                {plugins.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
                    <Package className="mx-auto h-8 w-8 text-muted-foreground/60" />
                    <h3 className="mt-3 text-base font-semibold">No plugins installed</h3>
                    <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                      Paste a plugin repository's GitHub URL into any project's chat and ask
                      LampCode to install it.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {plugins.map((plugin) => (
                      <Card
                        key={plugin.id}
                        className={
                          plugin.enabled
                            ? "border-border/70 bg-card/70"
                            : "border-border/40 bg-card/30 opacity-75"
                        }
                      >
                        <CardHeader className="space-y-3 pb-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <CardTitle className="break-words text-base">{plugin.name}</CardTitle>
                              <CardDescription className="mt-1 text-xs">
                                v{plugin.version} · {plugin.publisher} · {plugin.license} · commit{" "}
                                {plugin.commit}
                              </CardDescription>
                            </div>
                            <Badge variant={plugin.enabled ? "default" : "secondary"}>
                              {plugin.enabled ? "Enabled" : "Disabled"}
                            </Badge>
                          </div>
                          <p className="text-sm leading-relaxed text-muted-foreground">
                            {plugin.description}
                          </p>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          <div className="flex flex-wrap gap-1.5">
                            {(["skill", "agent", "command", "mcp"] as const)
                              .filter((kind) => plugin.counts[kind] > 0)
                              .map((kind) => (
                                <Badge key={kind} variant="outline" className="text-[11px]">
                                  {plugin.counts[kind]} {CAPABILITY_LABEL[kind]}
                                  {plugin.counts[kind] === 1 ? "" : "s"}
                                </Badge>
                              ))}
                            {plugin.capabilities.length === 0 && (
                              <span className="text-xs text-muted-foreground">
                                No capabilities in this package.
                              </span>
                            )}
                          </div>

                          {plugin.counts.mcp > 0 && (
                            <p className="flex items-start gap-2 text-xs text-muted-foreground">
                              <Plug className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              Its MCP entries are templates. Connect one on the{" "}
                              <Link to="/mcp" className="underline hover:text-foreground">
                                MCP page
                              </Link>{" "}
                              before a build can use it.
                            </p>
                          )}

                          <ul className="space-y-1 text-xs text-muted-foreground">
                            {plugin.capabilities.slice(0, 6).map((cap) => (
                              <li key={cap.id} className="truncate">
                                <span className="text-foreground/80">
                                  {CAPABILITY_LABEL[cap.kind]}:
                                </span>{" "}
                                {cap.name} — {cap.description}
                              </li>
                            ))}
                            {plugin.capabilities.length > 6 && (
                              <li>and {plugin.capabilities.length - 6} more</li>
                            )}
                          </ul>

                          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-3">
                            <div className="flex items-center gap-2">
                              <Switch
                                checked={plugin.enabled}
                                disabled={busyId === plugin.id}
                                onCheckedChange={(enabled) =>
                                  void pluginAction(plugin, enabled ? "enable" : "disable")
                                }
                                aria-label={`Enable ${plugin.name}`}
                              />
                              <span className="text-xs text-muted-foreground">
                                Available to load
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              {plugin.repository && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="gap-1.5 text-xs"
                                  asChild
                                >
                                  <a
                                    href={plugin.repository}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" /> Source
                                  </a>
                                </Button>
                              )}
                              {plugin.rollbackTo && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="gap-1.5 text-xs"
                                  disabled={busyId === plugin.id}
                                  onClick={() => void pluginAction(plugin, "rollback")}
                                >
                                  <History className="h-3.5 w-3.5" /> Back to v{plugin.rollbackTo}
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={busyId === plugin.id}
                                onClick={() => setUninstalling(plugin)}
                                aria-label={`Uninstall ${plugin.name}`}
                              >
                                <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                              </Button>
                            </div>
                          </div>
                          <div className="flex justify-between text-[11px] text-muted-foreground">
                            <span>
                              {plugin.pluginId} · revision {plugin.revision}
                            </span>
                            <span>
                              Installed {new Date(plugin.installedAt).toLocaleDateString()}
                            </span>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </section>

              <Card className="border-border/60 bg-card/50">
                <CardContent className="flex items-start gap-3 p-4">
                  <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium">Skills are separate, and on purpose</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      A skill is instructions the agent READS. A tool is code it RUNS, pinned to the
                      exact version that passed its test. Editing a tool as a document would replace
                      its code and that verified pin, so tools are managed here and nowhere else.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>

        <Dialog
          open={openTool !== null}
          onOpenChange={(open) => {
            if (!open) {
              setOpenTool(null);
              setOpenFiles(null);
            }
          }}
        >
          <DialogContent className="max-h-[80vh] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{openTool?.name}</DialogTitle>
              <DialogDescription>
                The exact files that passed the self-test, as stored. Read-only.
              </DialogDescription>
            </DialogHeader>
            {openFiles === null ? (
              <div className="flex items-center justify-center py-10 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : Object.keys(openFiles).length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">
                Could not load this tool's files.
              </p>
            ) : (
              <div className="space-y-4">
                {Object.entries(openFiles)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([path, body]) => (
                    <div key={path} className="space-y-1.5">
                      <p className="font-mono text-xs text-muted-foreground">{path}</p>
                      <pre className="max-h-64 overflow-auto rounded-lg border border-border/60 bg-muted/30 p-3 text-[11px] leading-relaxed">
                        <code>{body}</code>
                      </pre>
                    </div>
                  ))}
              </div>
            )}
          </DialogContent>
        </Dialog>

        <AlertDialog
          open={deletingTool !== null}
          onOpenChange={(open) => {
            if (!open) setDeletingTool(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {deletingTool?.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                This removes the tool and its files for good. Your builds stop using it immediately.
                If you only want to pause it, turn it off instead — the switch keeps the tested
                version. The agent can write a new tool later if a build needs one.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busyId === deletingTool?.id}>Keep it</AlertDialogCancel>
              <AlertDialogAction
                onClick={(event) => {
                  event.preventDefault();
                  void removeTool();
                }}
                disabled={busyId === deletingTool?.id}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {busyId === deletingTool?.id ? "Deleting…" : "Delete tool"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={uninstalling !== null}
          onOpenChange={(open) => {
            if (!open) setUninstalling(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Uninstall {uninstalling?.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                Its skills, agents, commands and MCP templates disappear from future builds, and so
                does its version history — an uninstall cannot be rolled back. You can install it
                again from its repository.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busyId === uninstalling?.id}>Keep it</AlertDialogCancel>
              <AlertDialogAction
                onClick={(event) => {
                  event.preventDefault();
                  if (uninstalling) void pluginAction(uninstalling, "uninstall");
                }}
                disabled={busyId === uninstalling?.id}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {busyId === uninstalling?.id ? "Uninstalling…" : "Uninstall"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Shell>
    </RequireAuth>
  );
}
