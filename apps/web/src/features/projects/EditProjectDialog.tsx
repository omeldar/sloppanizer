import type { Project, UpdateProject } from "@organizer/shared";
import { type FormEvent, useState } from "react";
import { Dialog, DialogActions, DialogBody } from "../../components/Dialog.tsx";
import { Button, Field, TextInput } from "../../components/ui.tsx";
import { currentSpace, errorMessage } from "../../lib/api.ts";
import { useUpdateProject } from "../../lib/queries.ts";
import { DELETE_SUMMARY, DeleteProjectForm } from "./DeleteProject.tsx";
import { ColorChoice } from "./NewProjectDialog.tsx";
import styles from "./Projects.module.css";

/**
 * Name, description and color of a project; the slug (and with it the URL) stays. At the bottom, in your
 * own tab, "Delete project…" turns the dialog into the delete confirmation (S5#24); `startWith="delete"`
 * opens it there (the sidebar menu's Delete project).
 */
export function EditProjectDialog({
  project,
  onOpenChange,
  startWith = "edit",
}: {
  project: Project | null;
  onOpenChange: (open: boolean) => void;
  startWith?: "edit" | "delete";
}) {
  // null: the step the dialog was opened with. Reset whenever it closes.
  const [step, setStep] = useState<"edit" | "delete" | null>(null);
  const current = step ?? startWith;
  // A shared project's tab: only its owners delete it, under Share and settings.
  const canDelete = currentSpace() === null;
  const deleting = canDelete && current === "delete";
  const change = (open: boolean) => {
    if (!open) setStep(null);
    onOpenChange(open);
  };
  return (
    <Dialog
      open={project !== null}
      onOpenChange={change}
      title={deleting && project ? `Delete ${project.name}?` : "Edit project"}
      description={deleting ? DELETE_SUMMARY : undefined}
      width={deleting ? 460 : 420}
    >
      {project && (
        <>
          {/* Hidden, not unmounted, so Back returns to what was typed. */}
          <div hidden={deleting}>
            <EditProjectForm
              key={project.id}
              project={project}
              onDone={() => change(false)}
              onDelete={canDelete ? () => setStep("delete") : undefined}
            />
          </div>
          {deleting && (
            <DeleteProjectForm
              key={project.id}
              project={project}
              // Opened straight to delete, there is nothing to go back to.
              backLabel={startWith === "delete" ? "Keep it" : "Back"}
              onBack={() => (startWith === "delete" ? change(false) : setStep("edit"))}
              onDeleted={() => change(false)}
            />
          )}
        </>
      )}
    </Dialog>
  );
}

/** Only the fields that changed, so an untouched form sends nothing. */
export function projectPatch(
  project: Pick<Project, "name" | "description" | "color">,
  next: { name: string; description: string; color: string },
): UpdateProject {
  const name = next.name.trim();
  return {
    ...(name !== project.name && { name }),
    ...(next.description !== project.description && { description: next.description }),
    ...(next.color.toLowerCase() !== project.color.toLowerCase() && { color: next.color }),
  };
}

function EditProjectForm({
  project,
  onDone,
  onDelete,
}: {
  project: Project;
  onDone: () => void;
  /** Offers "Delete project…" under the form; left out in a shared project's tab. */
  onDelete?: () => void;
}) {
  const update = useUpdateProject();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [color, setColor] = useState(project.color);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const patch = projectPatch(project, { name, description, color });
    try {
      if (Object.keys(patch).length > 0) await update.mutateAsync({ id: project.id, patch });
      onDone();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <DialogBody onSubmit={submit}>
      <Field label="Name">
        <TextInput
          value={name}
          onChange={(e) => setName(e.target.value)}
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens to change the name or color
          autoFocus
          required
          maxLength={100}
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
      <DialogActions>
        <Button type="submit" variant="primary" disabled={!name.trim() || update.isPending}>
          Save
        </Button>
      </DialogActions>
      {onDelete && (
        <section className={styles.dangerZone} aria-labelledby={`delete-project-${project.id}`}>
          <div>
            <h3 className={styles.dangerTitle} id={`delete-project-${project.id}`}>
              Delete this project
            </h3>
            <p className={styles.dangerText}>Its todos move to the Inbox, its notes stay.</p>
          </div>
          <Button variant="danger" size="sm" onClick={onDelete}>
            Delete project…
          </Button>
        </section>
      )}
    </DialogBody>
  );
}
