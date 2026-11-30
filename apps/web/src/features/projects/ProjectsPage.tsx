import type { IntakeKey, Project, Space } from "@organizer/shared";
import { Link } from "@tanstack/react-router";
import { type CSSProperties, useState } from "react";
import { useCurrentAccount } from "../../app/account.tsx";
import { useToast } from "../../components/toast/ToastProvider.tsx";
import { Button, EmptyState, ErrorState, Loading, PageHeader } from "../../components/ui.tsx";
import { useKeys } from "../../keyboard/KeyboardProvider.tsx";
import { currentSpace, errorMessage } from "../../lib/api.ts";
import { accountBase } from "../../lib/entry.ts";
import { useIntakeKeys } from "../../lib/intake.ts";
import { useProjects, useUpdateProject } from "../../lib/queries.ts";
import { spaceHref, useSpaces } from "../../lib/spaces.ts";
import { useIsSession } from "../settings/SessionOnly.tsx";
import { NewSpaceDialog, SpaceDialog } from "../spaces/SpaceDialogs.tsx";
import styles from "./ManageProjects.module.css";
import { NewProjectDialog } from "./NewProjectDialog.tsx";

/**
 * Projects (S5#23): every project in one place. Your own ones are made, changed, archived and deleted
 * here (each has a settings page with its intake keys); shared projects are listed with your role and open
 * Share and settings, where owners rename or delete them as before.
 */
export function ProjectsPage() {
  if (currentSpace() !== null) return <InSpace />;
  return <ManageProjects />;
}

/** A shared project's tab has one project, which its owners change from their own tab. */
function InSpace() {
  const account = useCurrentAccount();
  return (
    <>
      <PageHeader title="Projects" />
      <EmptyState>
        A shared project is changed by its owners, under Share and settings in their own tab.{" "}
        {account && <a href={`${accountBase(account.username)}/projects`}>Go to your projects</a>}
      </EmptyState>
    </>
  );
}

function ManageProjects() {
  const projects = useProjects();
  const session = useIsSession();
  const keys = useIntakeKeys(session);
  const [creating, setCreating] = useState(false);
  const all = projects.data ?? [];
  const open = all.filter((p) => p.archivedAt === null);
  const archived = all.filter((p) => p.archivedAt !== null);
  // Null until the keys are read (and always outside the browser session): the column stays empty.
  const keyCounts = session && keys.data ? activeKeyCounts(keys.data) : null;
  useKeys([{ keys: "a", run: () => setCreating(true), label: "New project", group: "Projects" }]);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Projects"
        meta={
          projects.data
            ? `${open.length} open${archived.length > 0 ? `, ${archived.length} archived` : ""}`
            : undefined
        }
        actions={
          <Button variant="primary" hint="a" onClick={() => setCreating(true)}>
            New project
          </Button>
        }
      />
      <p className={styles.intro}>
        Change a project&apos;s name, address and color, archive it or delete it
        {session ? ", and give it intake keys so your websites can send reports into it" : ""}. Choose
        Settings on a project.
      </p>

      {projects.isPending && <Loading />}
      {projects.isError && <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />}
      {projects.data && open.length === 0 && (
        <EmptyState>No open projects. Choose New project to make one.</EmptyState>
      )}
      {open.length > 0 && <ProjectTable label="Open projects" items={open} keyCounts={keyCounts} />}
      {archived.length > 0 && (
        <details className={styles.archived}>
          <summary className={styles.summary}>Archived ({archived.length})</summary>
          <ProjectTable label="Archived projects" items={archived} keyCounts={keyCounts} />
        </details>
      )}

      <SharedProjects />

      <NewProjectDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

/** Active intake keys per project id. */
export function activeKeyCounts(keys: readonly IntakeKey[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const key of keys) {
    if (key.revokedAt === null) counts.set(key.projectId, (counts.get(key.projectId) ?? 0) + 1);
  }
  return counts;
}

function ProjectTable({
  label,
  items,
  keyCounts,
}: {
  label: string;
  items: Project[];
  /** Null while they load and outside the browser session, where intake keys cannot be read. */
  keyCounts: Map<number, number> | null;
}) {
  return (
    <ol className={styles.bay} aria-label={label}>
      <li className={styles.header} aria-hidden="true">
        <span>Project</span>
        <span>Address</span>
        <span>Open</span>
        <span>Intake keys</span>
        <span />
      </li>
      {items.map((project) => (
        <ProjectRow
          key={project.id}
          project={project}
          keyCount={keyCounts ? (keyCounts.get(project.id) ?? 0) : null}
        />
      ))}
    </ol>
  );
}

function ProjectRow({ project, keyCount }: { project: Project; keyCount: number | null }) {
  const update = useUpdateProject();
  const toast = useToast();
  const archived = project.archivedAt !== null;
  const toggleArchive = async () => {
    try {
      await update.mutateAsync({ id: project.id, patch: { archived: !archived } });
      toast.show({ message: archived ? `Restored ${project.name}` : `Archived ${project.name}` });
    } catch (failure) {
      toast.show({ tone: "error", message: `Could not change ${project.name}. ${errorMessage(failure)}` });
    }
  };
  return (
    <li className={styles.row}>
      <span className={styles.name}>
        <span className={styles.swatch} style={{ "--swatch": project.color } as CSSProperties} />
        {archived ? (
          <span className={styles.nameText}>{project.name}</span>
        ) : (
          <Link to="/projects/$slug" params={{ slug: project.slug }} className={styles.nameText}>
            {project.name}
          </Link>
        )}
      </span>
      <span className={styles.mono}>/projects/{project.slug}</span>
      <span className={styles.mono}>{project.openCount}</span>
      <span className={styles.mono}>{keyCount === null ? "" : keyCount}</span>
      <span className={styles.actions}>
        <Link
          to="/projects/$slug/settings"
          params={{ slug: project.slug }}
          className={styles.linkButton}
          aria-label={`Settings of ${project.name}`}
        >
          Settings
        </Link>
        <Button size="sm" variant="ghost" onClick={() => void toggleArchive()} disabled={update.isPending}>
          {archived ? "Restore" : "Archive"}
        </Button>
      </span>
    </li>
  );
}

/** Shared projects you are in, with your role; Share and settings is the same dialog as in the sidebar. */
function SharedProjects() {
  const spaces = useSpaces();
  const account = useCurrentAccount();
  const [creating, setCreating] = useState(false);
  const [managingId, setManagingId] = useState<number | null>(null);
  const list = spaces.data ?? [];
  const managing: Space | null = list.find((s) => s.id === managingId) ?? null;
  return (
    <section className={styles.shared} aria-labelledby="shared-projects">
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle} id="shared-projects">
          Shared projects
        </h2>
        <Button onClick={() => setCreating(true)}>New shared project</Button>
      </div>
      <p className={styles.intro}>
        Worked on with other people. Owners rename, recolor and delete them and choose who has access; members
        can leave. Intake keys are for your own projects only.
      </p>
      {spaces.isPending && <Loading />}
      {spaces.isError && <ErrorState error={spaces.error} onRetry={() => void spaces.refetch()} />}
      {spaces.data && list.length === 0 && <EmptyState>You are in no shared project.</EmptyState>}
      {list.length > 0 && (
        <ol className={`${styles.bay} ${styles.sharedBay}`} aria-label="Shared projects">
          <li className={styles.header} aria-hidden="true">
            <span>Project</span>
            <span>Your role</span>
            <span>People</span>
            <span>Open</span>
            <span />
          </li>
          {list.map((space) => (
            <li key={space.id} className={styles.row}>
              <span className={styles.name}>
                <span className={styles.swatch} style={{ "--swatch": space.color } as CSSProperties} />
                {account ? (
                  <a href={spaceHref(account.username, space)} className={styles.nameText}>
                    {space.name}
                  </a>
                ) : (
                  <span className={styles.nameText}>{space.name}</span>
                )}
              </span>
              <span className={styles.cell}>{space.role === "owner" ? "Owner" : "Member"}</span>
              <span className={styles.mono}>{space.members.length}</span>
              <span className={styles.mono}>{space.openCount}</span>
              <span className={styles.actions}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setManagingId(space.id)}
                  aria-label={`Share and settings of ${space.name}`}
                >
                  Share and settings
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      <NewSpaceDialog open={creating} onOpenChange={setCreating} />
      <SpaceDialog space={managing} onOpenChange={(on) => !on && setManagingId(null)} />
    </section>
  );
}
