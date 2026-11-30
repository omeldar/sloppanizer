import { type Project, Slug, type UpdateProject } from "@organizer/shared";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { type CSSProperties, type FormEvent, useState } from "react";
import { Dialog, DialogActions, DialogBody } from "../../components/Dialog.tsx";
import { useToast } from "../../components/toast/ToastProvider.tsx";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  PageHeader,
  TextInput,
} from "../../components/ui.tsx";
import { currentSpace, errorMessage } from "../../lib/api.ts";
import { useIntakeKeys } from "../../lib/intake.ts";
import { useDeleteProject, useProjects, useUpdateProject } from "../../lib/queries.ts";
import { ProjectIntakeKeys } from "../settings/IntakeKeysPage.tsx";
import { useIsSession } from "../settings/SessionOnly.tsx";
import styles from "./ManageProjects.module.css";
import { ColorChoice } from "./NewProjectDialog.tsx";
import { projectPatch } from "./EditProjectDialog.tsx";

const route = getRouteApi("/projects/$slug/settings");

/**
 * One project's settings (S5#23): name, address, description and color, its intake keys, archive and
 * delete. Your own projects only; a shared project is changed by its owners under Share and settings.
 */
export function ProjectSettingsPage() {
  const { slug } = route.useParams();
  const projects = useProjects();
  const project = projects.data?.find((p) => p.slug === slug);

  if (currentSpace() !== null) {
    return (
      <>
        <PageHeader title="Project settings" />
        <EmptyState>
          A shared project is changed by its owners, under Share and settings in their own tab.
        </EmptyState>
      </>
    );
  }
  if (projects.isPending) return <Loading />;
  if (projects.isError) return <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />;
  if (!project) {
    return (
      <>
        <PageHeader title="Project not found" />
        <EmptyState>
          There is no project called {slug}. <Link to="/projects">See all projects</Link>.
        </EmptyState>
      </>
    );
  }
  return <Settings key={project.id} project={project} />;
}

function Settings({ project }: { project: Project }) {
  const session = useIsSession();
  const archived = project.archivedAt !== null;
  return (
    <div className={styles.page}>
      <PageHeader
        title={
          <span className={styles.titleRow}>
            <span className={styles.swatch} style={{ "--swatch": project.color } as CSSProperties} />
            {project.name}
          </span>
        }
        meta={archived ? "Archived" : undefined}
        actions={
          <>
            <Link to="/projects" className={styles.linkButton}>
              All projects
            </Link>
            {!archived && (
              <Link to="/projects/$slug" params={{ slug: project.slug }} className={styles.linkButton}>
                Open {project.name}
              </Link>
            )}
          </>
        }
      />
      <DetailsSection project={project} />
      {session && (
        <section className={styles.section} aria-label="Intake keys">
          <ProjectIntakeKeys project={project} />
        </section>
      )}
      <ArchiveSection project={project} />
      <DeleteSection project={project} />
    </div>
  );
}

/** What the details form sends: the dialog's fields, plus the slug when it changed. */
export function detailsPatch(
  project: Pick<Project, "name" | "description" | "color" | "slug">,
  next: { name: string; description: string; color: string; slug: string },
): UpdateProject {
  const slug = next.slug.trim();
  return { ...projectPatch(project, next), ...(slug !== project.slug && { slug }) };
}

function DetailsSection({ project }: { project: Project }) {
  const update = useUpdateProject();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState(project.name);
  const [slug, setSlug] = useState(project.slug);
  const [description, setDescription] = useState(project.description);
  const [color, setColor] = useState(project.color);
  const [error, setError] = useState<string | null>(null);
  const patch = detailsPatch(project, { name, description, color, slug });
  const changed = Object.keys(patch).length > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (patch.slug !== undefined) {
      const checked = Slug.safeParse(patch.slug);
      if (!checked.success) {
        setError(checked.error.issues[0]?.message ?? "Check the address.");
        return;
      }
    }
    setError(null);
    try {
      const saved = await update.mutateAsync({ id: project.id, patch });
      toast.show({ message: `Saved ${saved.name}` });
      // The page lives at the project's address: follow a new one.
      if (saved.slug !== project.slug) {
        void navigate({ to: "/projects/$slug/settings", params: { slug: saved.slug }, replace: true });
      }
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <section className={styles.section} aria-labelledby="project-details">
      <h2 className={styles.sectionTitle} id="project-details">
        Details
      </h2>
      <form className={styles.form} onSubmit={(e) => void submit(e)}>
        <Field label="Name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        </Field>
        <Field
          label="Address"
          hint={`Lowercase letters, digits and dashes. The project opens at /projects/${slug.trim() || "…"}; links to the old address stop working.`}
        >
          <TextInput
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            maxLength={64}
            spellCheck={false}
            autoCapitalize="off"
          />
        </Field>
        <Field label="Description">
          <textarea
            className={styles.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What the project is about (optional)"
            rows={3}
            maxLength={2000}
          />
        </Field>
        <ColorChoice value={color} onChange={setColor} />
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.formActions}>
          <Button type="submit" variant="primary" disabled={!changed || !name.trim() || update.isPending}>
            Save
          </Button>
        </div>
      </form>
    </section>
  );
}

function ArchiveSection({ project }: { project: Project }) {
  const update = useUpdateProject();
  const toast = useToast();
  const archived = project.archivedAt !== null;
  const run = async () => {
    try {
      await update.mutateAsync({ id: project.id, patch: { archived: !archived } });
      toast.show({ message: archived ? `Restored ${project.name}` : `Archived ${project.name}` });
    } catch (failure) {
      toast.show({ tone: "error", message: `Could not change ${project.name}. ${errorMessage(failure)}` });
    }
  };
  return (
    <section className={styles.section} aria-labelledby="project-archive">
      <h2 className={styles.sectionTitle} id="project-archive">
        {archived ? "Archived" : "Archive"}
      </h2>
      <p className={styles.text}>
        {archived
          ? "It is out of the sidebar and new todos cannot go into it; its intake keys are refused. Restore it to bring it back as it was."
          : "Takes it out of the sidebar and the project pickers. Its todos and notes stay in it, and its intake keys are refused until you restore it."}
      </p>
      <Button onClick={() => void run()} disabled={update.isPending}>
        {archived ? "Restore project" : "Archive project"}
      </Button>
    </section>
  );
}

/** What deleting does, in the words the dialog uses (follows the server: todos to the Inbox). */
export function deleteConsequences(openCount: number, keyCount: number | null): string[] {
  return [
    openCount === 0
      ? "Its todos, done ones included, move to the Inbox."
      : `Its todos move to the Inbox: ${openCount} open, and the done ones too. Each one's history says so.`,
    "Its notes stay, without a project.",
    ...(keyCount === null || keyCount === 0
      ? []
      : [
          `Its ${keyCount === 1 ? "intake key is" : `${keyCount} intake keys are`} deleted: sites using ${keyCount === 1 ? "it" : "them"} get refused.`,
        ]),
    "This cannot be undone. To keep it out of the way instead, archive it.",
  ];
}

function DeleteSection({ project }: { project: Project }) {
  const session = useIsSession();
  const keys = useIntakeKeys(session);
  const [open, setOpen] = useState(false);
  const keyCount = keys.data
    ? keys.data.filter((k) => k.projectId === project.id && k.revokedAt === null).length
    : null;
  return (
    <section className={`${styles.section} ${styles.danger}`} aria-labelledby="project-delete">
      <h2 className={styles.sectionTitle} id="project-delete">
        Delete
      </h2>
      <ul className={styles.consequences}>
        {deleteConsequences(project.openCount, keyCount).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete project
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${project.name}?`}
        description="Its todos move to the Inbox. This cannot be undone."
        width={460}
      >
        {open && <DeleteForm project={project} onCancel={() => setOpen(false)} />}
      </Dialog>
    </section>
  );
}

function DeleteForm({ project, onCancel }: { project: Project; onCancel: () => void }) {
  const del = useDeleteProject();
  const toast = useToast();
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim() === project.name.trim();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmed) return;
    try {
      await del.mutateAsync(project.id);
      toast.show({ message: `Deleted ${project.name}. Its todos are in the Inbox.` });
      void navigate({ to: "/projects", replace: true });
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <DialogBody onSubmit={submit}>
      <Field label={`Type ${project.name} to confirm`}>
        <TextInput
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens to type the name
          autoFocus
          spellCheck={false}
          autoComplete="off"
        />
      </Field>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onCancel}>Keep it</Button>
        <Button type="submit" variant="danger" disabled={!confirmed || del.isPending}>
          Delete project
        </Button>
      </DialogActions>
    </DialogBody>
  );
}
