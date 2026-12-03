import type { Project } from "@organizer/shared";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { DialogActions, DialogBody } from "../../components/Dialog.tsx";
import { useToast } from "../../components/toast/ToastProvider.tsx";
import { Button, Field, TextInput } from "../../components/ui.tsx";
import { errorMessage } from "../../lib/api.ts";
import { useIntakeKeys } from "../../lib/intake.ts";
import { useDeleteProject } from "../../lib/queries.ts";
import { useIsSession } from "../settings/SessionOnly.tsx";
import styles from "./Projects.module.css";

/** The dialog's line under "Delete <name>?". */
export const DELETE_SUMMARY = "This cannot be undone.";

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
  ];
}

/**
 * Deleting one of your own projects (S5#24): what happens, then type its name to confirm. Lives inside a
 * dialog (Edit project's danger zone, or the sidebar menu's Delete project). A shared project is deleted
 * by its owners under Share and settings instead, so callers only offer this in your own tab.
 */
export function DeleteProjectForm({
  project,
  onBack,
  backLabel = "Keep it",
  onDeleted,
}: {
  project: Project;
  /** Leaves the confirmation without deleting (back to the edit form, or closes the dialog). */
  onBack: () => void;
  backLabel?: string;
  onDeleted: () => void;
}) {
  const del = useDeleteProject();
  const toast = useToast();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const session = useIsSession();
  const keys = useIntakeKeys(session);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim() === project.name.trim();
  const keyCount = keys.data
    ? keys.data.filter((k) => k.projectId === project.id && k.revokedAt === null).length
    : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmed) return;
    setError(null);
    try {
      await del.mutateAsync(project.id);
      toast.show({ message: `Deleted ${project.name}. Its todos are in the Inbox.` });
      onDeleted();
      // Its page is gone: go where its todos went.
      if (pathname === `/projects/${project.slug}`) void navigate({ to: "/inbox", replace: true });
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <DialogBody onSubmit={submit}>
      <ul className={styles.consequences}>
        {deleteConsequences(project.openCount, keyCount).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <Field label={`Type ${project.name} to confirm`}>
        <TextInput
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- this step opens to type the name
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
        <Button onClick={onBack}>{backLabel}</Button>
        <Button type="submit" variant="danger" disabled={!confirmed || del.isPending}>
          Delete project
        </Button>
      </DialogActions>
    </DialogBody>
  );
}
