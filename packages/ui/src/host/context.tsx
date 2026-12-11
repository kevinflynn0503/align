import type { Collection, Host, Project } from "@align/contracts";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";
import { HostConnectionBridge } from "./connection.js";

const HostContext = createContext<Host | null>(null);

export function useHost(): Host {
  const host = useContext(HostContext);
  if (!host) throw new Error("HostProvider missing");
  return host;
}

export const queryKey = (collection: Collection) => [collection] as const;

const SKILL_LIBRARY_COLLECTIONS: readonly Collection[] = ["agents", "project"];
const ONBOARDING_COLLECTIONS: readonly Collection[] = ["project", "runs", "inbox"];
const ACTIVITY_COLLECTIONS: readonly Collection[] = [
  "runs",
  "tasks",
  "agents",
  "runtimes",
  "project",
];

interface ProjectScope {
  /**
   * Runs `open` (a Host call that makes another project current) as one project switch: the
   * current project's requests stop, its change notifications are ignored until the Host has
   * answered, and the window then moves to the new project's own entries (keys carry the root).
   */
  switchProject<T extends Project>(open: () => Promise<T>): Promise<T>;
  /** True while a switch is in flight. */
  switching(): boolean;
}
const ProjectScopeContext = createContext<ProjectScope | null>(null);

/** What a project page shows first, read before a switch shows the new project. */
const PRELOAD: readonly (readonly [Collection, (host: Host) => Promise<unknown>])[] = [
  ["areas", (host) => host.areas()],
  ["tasks", (host) => host.tasks()],
  ["agents", (host) => host.agents()],
  ["runs", (host) => host.runs()],
  ["workspaces", (host) => host.workspaces()],
];
const PRELOAD_WAIT_MS = 600;

export function useProjectScope(): ProjectScope {
  const scope = useContext(ProjectScopeContext);
  if (!scope) throw new Error("HostProvider missing");
  return scope;
}

/**
 * The projects this window has shown, so a cache entry can be told to belong to one of them:
 * scoped keys carry the repository root.
 */
const shownRoots = new Set<string>();
const currentRoot = (client: QueryClient): string | null => {
  const project = client.getQueryData<Project | null>(["project"]);
  if (project?.repoRoot) shownRoots.add(project.repoRoot);
  return project?.repoRoot ?? null;
};

/**
 * What a Host notification may refresh: entries of the project on screen, and entries that
 * belong to no project. A notification that arrives after the window moved on describes the
 * project it left; refreshing that project's entries would ask the Host about a project it no
 * longer has, and the answer is an error (or another project's data).
 */
export function refreshable(client: QueryClient) {
  const root = currentRoot(client);
  return (query: { queryKey: readonly unknown[] }) =>
    !query.queryKey.some(
      (part) => typeof part === "string" && part !== root && shownRoots.has(part),
    );
}

/**
 * Wires Host change notifications into query invalidation. A change is a
 * wake-up, never data: the UI always refetches the named collection.
 */
function ChangeBridge({ host, scope }: { host: Host; scope: ProjectScope }) {
  const client = useQueryClient();
  useEffect(() => {
    let activityWake: ReturnType<typeof setTimeout> | undefined;
    const stop = host.subscribe((change) => {
      // Notifications raised by the switch itself describe a project the window is leaving; the
      // next project's queries start after the switch, from the Host's answer.
      if (scope.switching()) return;
      const refresh = (key: readonly unknown[]) =>
        void client.invalidateQueries({ queryKey: key, predicate: refreshable(client) });
      refresh(queryKey(change.collection));
      if (change.collection === "understanding") refresh(["understanding"]);
      if (change.collection === "runs") refresh(["timeline"]);
      if (change.collection === "runtimes") refresh(["native-skills"]);
      if (SKILL_LIBRARY_COLLECTIONS.includes(change.collection)) refresh(["skill-library"]);
      if (ONBOARDING_COLLECTIONS.includes(change.collection)) refresh(["onboarding"]);
      if (ACTIVITY_COLLECTIONS.includes(change.collection) && !activityWake) {
        activityWake = setTimeout(() => {
          activityWake = undefined;
          void client.invalidateQueries({
            queryKey: ["agent-activity"],
            predicate: refreshable(client),
          });
        }, 100);
      }
    });
    return () => {
      stop();
      if (activityWake) clearTimeout(activityWake);
    };
  }, [client, host, scope]);
  return null;
}

export function HostProvider({ host, children }: { host: Host; children: ReactNode }) {
  const client = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          // "online" is only switched off to hold reads during a project switch (switchProject);
          // coming back must not refetch what is on screen.
          queries: {
            staleTime: Infinity,
            retry: false,
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
          },
        },
      }),
    [],
  );
  const switches = useRef(0);
  // A connection change refreshes what is on screen, not the project the window just left.
  const connection = useMemo(
    () => ({
      cancelQueries: () => client.cancelQueries(),
      // The switch itself changes the Host's connection (a new epoch on the new project); that
      // is not a reason to refresh the project being left.
      invalidateQueries: () =>
        switches.current > 0
          ? Promise.resolve()
          : client.invalidateQueries({ predicate: refreshable(client) }),
    }),
    [client],
  );
  const scope = useMemo<ProjectScope>(
    () => ({
      switching: () => switches.current > 0,
      switchProject: async (open) => {
        switches.current++;
        try {
          // Requests for the project being left stop here; what they would have answered is
          // never read as the next project's.
          // From here until the page shows the new project, the Host may already be on it while
          // the page still shows the old one: every read but the new project's preload is held
          // (React Query pauses fetches while "offline").
          onlineManager.setOnline(false);
          await client.cancelQueries();
          const opened = await open();
          // The page on screen stays until the new project's main data is in: swapping to empty
          // lists and filling them in a moment later is the flash. A slow read is not waited on
          // past a short bound; the page then fills in as it arrives.
          try {
            await Promise.race([
              Promise.all(
                PRELOAD.map(([collection, read]) =>
                  client.prefetchQuery({
                    queryKey: [collection, opened.repoRoot],
                    queryFn: () => read(host),
                    networkMode: "always",
                  }),
                ),
              ),
              new Promise((done) => setTimeout(done, PRELOAD_WAIT_MS)),
            ]);
          } finally {
            // reads held for the project being left are dropped, not resumed against the new one
            await client.cancelQueries({
              predicate: (q) => !q.queryKey.includes(opened.repoRoot),
            });
          }
          // Every project-scoped key carries the repository root, so moving to the new root is
          // one write: its queries start (or show what they kept and refresh) and the old
          // project's entries stay where they are, under its own root.
          client.setQueryData(["project"], opened);
          currentRoot(client);
          // What this project kept from an earlier visit is shown, and refreshed: nobody told this
          // window about its changes while it was away.
          void client.invalidateQueries({
            predicate: (q) =>
              q.queryKey.includes(opened.repoRoot) || q.queryKey.includes(opened.id),
          });
          return opened;
        } catch (error) {
          // Still on the same project: what was stopped starts again.
          void client.invalidateQueries();
          throw error;
        } finally {
          switches.current--;
          // reads resume once no switch is in flight; an overlapping one keeps them held
          if (switches.current === 0) onlineManager.setOnline(true);
        }
      },
    }),
    [client, host],
  );
  return (
    <HostContext.Provider value={host}>
      <ProjectScopeContext.Provider value={scope}>
        <QueryClientProvider client={client}>
          <HostConnectionBridge host={host} client={connection}>
            <ChangeBridge host={host} scope={scope} />
            {children}
          </HostConnectionBridge>
        </QueryClientProvider>
      </ProjectScopeContext.Provider>
    </HostContext.Provider>
  );
}
