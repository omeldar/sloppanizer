import {
  IntakeOrigin,
  IntakeSource,
  type IntakeKey,
  MAX_INTAKE_KEYS,
  type Project,
  type UpdateIntakeKeyInput,
} from "@organizer/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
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
import { useKeys } from "../../keyboard/KeyboardProvider.tsx";
import { errorMessage } from "../../lib/api.ts";
import { absoluteTime, relativeTime } from "../../lib/format.ts";
import {
  createIntakeKey,
  intakeEndpoint,
  useIntakeKeys,
  useRevokeIntakeKey,
  useUpdateIntakeKey,
} from "../../lib/intake.ts";
import { useOwnProjects } from "../../lib/spaces.ts";
import { SessionOnly } from "./SessionOnly.tsx";
import styles from "./Tokens.module.css";
import own from "./IntakeKeys.module.css";

/** Shown once after creating a key; lives only in this page's state. */
interface Created {
  key: IntakeKey;
  raw: string;
}

/**
 * Settings, Intake keys (#60): keys other websites use to send bug reports and feature requests into one
 * project. Made, listed, changed and revoked here (browser session only, like API tokens). Each project's
 * settings page has the same list for that project alone (S5#23).
 */
export function IntakeKeysPage() {
  return (
    <SessionOnly>
      <IntakeKeys />
    </SessionOnly>
  );
}

/**
 * The keys of one project, for its settings page (S5#23): the same list, form and actions, with the
 * project fixed. The caller makes sure it is the browser session (tokens cannot manage keys).
 */
export function ProjectIntakeKeys({ project }: { project: Project }) {
  return <IntakeKeys project={project} />;
}

const INTRO =
  "Your other websites can send bug reports and feature requests into one of your projects. A key can " +
  "only add a todo to its project, from the sites you list, a few times an hour. What visitors write is " +
  "kept as plain text, and reports never get the agent label: read them, then add it yourself.";

/** Working: not revoked, and its project still exists. */
const isActive = (k: IntakeKey) => k.revokedAt === null && k.projectName !== null;

function IntakeKeys({ project }: { project?: Project }) {
  const keys = useIntakeKeys();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [editing, setEditing] = useState<IntakeKey | null>(null);
  const [revoking, setRevoking] = useState<IntakeKey | null>(null);
  const all = keys.data ?? [];
  // The limit counts every active key of the account, also on a project's page.
  const activeCount = all.filter(isActive).length;
  const mine = project ? all.filter((k) => k.projectId === project.id) : all;
  const active = mine.filter(isActive);
  const inactive = mine.filter((k) => !isActive(k));
  const archived = project !== undefined && project.archivedAt !== null;
  useKeys(
    archived
      ? []
      : [{ keys: "a", run: () => setCreating(true), label: "New intake key", group: "Intake keys" }],
  );

  const newButton = (
    <Button
      variant="primary"
      hint="a"
      onClick={() => setCreating(true)}
      disabled={activeCount >= MAX_INTAKE_KEYS || archived}
      title={
        activeCount >= MAX_INTAKE_KEYS
          ? `At most ${MAX_INTAKE_KEYS} active keys. Revoke one first.`
          : undefined
      }
    >
      New intake key
    </Button>
  );

  let head: ReactNode;
  if (project) {
    head = (
      <>
        <div className={own.sectionHead}>
          <h2 className={own.sectionTitle} id="intake-keys">
            Intake keys
          </h2>
          {keys.data && <span className={own.sectionMeta}>{active.length} active</span>}
          {newButton}
        </div>
        <p className={styles.intro}>
          {archived
            ? `${project.name} is archived: its keys are refused until you restore it, and no new key can be made.`
            : `Other websites can send bug reports and feature requests into ${project.name}. A key can only add a todo here, from the sites you list, a few times an hour. Reports are plain text and never get the agent label.`}
        </p>
      </>
    );
  } else {
    head = (
      <>
        <PageHeader
          title="Intake keys"
          meta={keys.data ? `${active.length} active` : undefined}
          actions={newButton}
        />
        <p className={styles.intro}>
          {INTRO} Each project&apos;s keys are also on its settings page, under{" "}
          <Link to="/projects">Projects</Link>.
        </p>
      </>
    );
  }

  return (
    <div className={project ? undefined : styles.page}>
      {head}

      {created && <CreatedPanel created={created} onClose={() => setCreated(null)} />}

      {keys.isPending && <Loading />}
      {keys.isError && <ErrorState error={keys.error} onRetry={() => void keys.refetch()} />}
      {keys.data && active.length === 0 && (
        <EmptyState>
          {project
            ? `No intake keys for ${project.name}.${archived ? "" : " Choose New intake key to put a report form on one of your sites."}`
            : "No intake keys. Choose New intake key to put a report form on one of your sites."}
        </EmptyState>
      )}
      {active.length > 0 && (
        <KeyTable
          label="Active intake keys"
          items={active}
          showProject={!project}
          onEdit={setEditing}
          onRevoke={setRevoking}
        />
      )}
      {inactive.length > 0 && (
        <details className={styles.inactive}>
          <summary className={styles.summary}>Revoked ({inactive.length})</summary>
          <KeyTable label="Revoked intake keys" items={inactive} showProject={!project} />
        </details>
      )}

      <Dialog open={creating} onOpenChange={setCreating} title="New intake key" width={520}>
        {creating && (
          <NewKeyForm
            project={project}
            onCancel={() => setCreating(false)}
            onCreated={(next) => {
              setCreating(false);
              setCreated(next);
            }}
          />
        )}
      </Dialog>
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title={`Change ${editing?.name ?? ""}`}
        description="The key stays the same: sites that use it keep working with the new settings."
        width={520}
      >
        {editing && <EditKeyForm key={editing.id} item={editing} onDone={() => setEditing(null)} />}
      </Dialog>
      <Dialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={`Revoke ${revoking?.name ?? ""}?`}
        description="The site's report form stops working right away."
        width={440}
      >
        {revoking && <RevokeActions item={revoking} onDone={() => setRevoking(null)} />}
      </Dialog>
    </div>
  );
}

/** The form a site puts in its page, with this key and endpoint filled in. */
export function formSnippet(raw: string, endpoint: string): string {
  return `<form id="report">
  <select name="kind"><option value="bug">Bug</option><option value="feature">Feature request</option></select>
  <input name="title" maxlength="200" placeholder="Title" required />
  <textarea name="description" maxlength="5000" placeholder="What happened, or what you would like"></textarea>
  <input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true" />
  <button type="submit">Send</button>
  <p id="report-status" role="status"></p>
</form>
<script>
  document.getElementById("report").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = document.getElementById("report-status");
    const data = Object.fromEntries(new FormData(form));
    const response = await fetch(${JSON.stringify(endpoint)}, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: ${JSON.stringify(raw)}, ...data, page: location.pathname }),
    }).catch(() => null);
    if (response?.ok) form.reset();
    status.textContent = response?.ok ? "Thanks, it is in." : "That did not work. Try again later.";
  });
</script>`;
}

function CreatedPanel({ created, onClose }: { created: Created; onClose: () => void }) {
  const toast = useToast();
  const copy = (text: string, what: string) =>
    void navigator.clipboard
      .writeText(text)
      .then(() => toast.show({ message: `Copied ${what}` }))
      .catch(() =>
        toast.show({ tone: "error", message: "Could not copy. Select the text and copy it by hand." }),
      );
  const snippet = formSnippet(created.raw, intakeEndpoint());
  return (
    <section className={styles.created} aria-label={`New intake key ${created.key.name}`}>
      <h2 className={styles.createdTitle}>New intake key {created.key.name}</h2>
      <p className={styles.createdNote}>Copy it now. It is not shown again.</p>
      <div className={styles.rawRow}>
        <code className={styles.raw}>{created.raw}</code>
        <Button variant="primary" onClick={() => copy(created.raw, `the key ${created.key.name}`)}>
          Copy
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
      </div>
      <p className={styles.createdNote}>A report form for the site, with this key in it:</p>
      <div className={styles.rawRow}>
        <pre className={own.snippet}>{snippet}</pre>
        <Button onClick={() => copy(snippet, "the form")}>Copy</Button>
      </div>
    </section>
  );
}

function KeyTable({
  label,
  items,
  showProject,
  onEdit,
  onRevoke,
}: {
  label: string;
  items: IntakeKey[];
  showProject: boolean;
  onEdit?: (item: IntakeKey) => void;
  onRevoke?: (item: IntakeKey) => void;
}) {
  return (
    <ol className={`${styles.bay} ${own.bay}`} data-project={showProject || undefined} aria-label={label}>
      <li className={styles.header} aria-hidden="true">
        <span>Name</span>
        <span>Starts with</span>
        {showProject && <span>Project</span>}
        <span>Sites</span>
        <span>Reports</span>
        <span>Last report</span>
        <span />
      </li>
      {items.map((item) => (
        <li key={item.id} className={styles.row}>
          <span className={styles.name}>
            {item.name}
            <span className={own.source}> source::{item.source}</span>
          </span>
          <span className={styles.mono}>{item.prefix}</span>
          {showProject && <span className={own.cell}>{item.projectName ?? "Deleted project"}</span>}
          <span className={own.cell} title={item.allowedOrigins.join("\n") || undefined}>
            {sitesText(item.allowedOrigins)}
          </span>
          <span className={styles.mono} title={`At most ${item.limitPerHour} an hour`}>
            {item.useCount} ({item.limitPerHour}/h)
          </span>
          <span className={styles.mono} title={item.lastUsedAt ? absoluteTime(item.lastUsedAt) : undefined}>
            {item.revokedAt
              ? `Revoked ${absoluteTime(item.revokedAt)}`
              : item.lastUsedAt
                ? relativeTime(item.lastUsedAt)
                : "Never"}
          </span>
          <span className={`${styles.actions} ${own.actions}`}>
            {onEdit && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onEdit(item)}
                aria-label={`Change ${item.name}`}
              >
                Change
              </Button>
            )}
            {onRevoke && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onRevoke(item)}
                aria-label={`Revoke ${item.name}`}
              >
                Revoke
              </Button>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

const sitesText = (origins: readonly string[]): string =>
  origins.length === 0 ? "Servers only" : origins.map((o) => o.replace(/^https?:\/\//, "")).join(", ");

/** The sites field: one address per line or comma; each must be a site address like https://a.example. */
export function parseOrigins(text: string): { origins: string[]; error: string | null } {
  const parts = text
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const origins: string[] = [];
  for (const part of parts) {
    const parsed = IntakeOrigin.safeParse(part);
    if (!parsed.success)
      return { origins: [], error: parsed.error.issues[0]?.message ?? "Not a site address." };
    if (!origins.includes(parsed.data)) origins.push(parsed.data);
  }
  return { origins, error: null };
}

function NewKeyForm({
  project,
  onCancel,
  onCreated,
}: {
  /** Set on a project's settings page: the key is for it, no choice. */
  project?: Project;
  onCancel: () => void;
  onCreated: (created: Created) => void;
}) {
  const client = useQueryClient();
  const projects = useOwnProjects(project === undefined);
  const open = (projects.data ?? []).filter((p) => p.archivedAt === null);
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [source, setSource] = useState("");
  const [sites, setSites] = useState("");
  const [limit, setLimit] = useState("30");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = project?.id ?? projectId ?? open[0]?.id ?? null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const site = IntakeSource.safeParse(source);
    const { origins, error: originError } = parseOrigins(sites);
    const perHour = Number(limit);
    const problem = !site.success
      ? (site.error.issues[0]?.message ?? "Check the site name.")
      : (originError ?? limitProblem(perHour) ?? (chosen === null ? "Make a project first." : null));
    if (problem || !site.success || chosen === null) {
      setError(problem);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await createIntakeKey(client, {
        name: name.trim(),
        projectId: chosen,
        source: site.data,
        allowedOrigins: origins,
        limitPerHour: perHour,
      });
      onCreated(result);
    } catch (failure) {
      setError(errorMessage(failure));
      setPending(false);
    }
  };

  return (
    <DialogBody onSubmit={submit}>
      <Field label="Name" hint="Which site or form, e.g. GoH website.">
        {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens to type a name */}
        <TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
      </Field>
      {!project && (
        <Field label="Project" hint="Reports land here as todos.">
          <select
            className={styles.select}
            value={chosen ?? ""}
            onChange={(e) => setProjectId(Number(e.target.value))}
          >
            {open.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Site name" hint="Short, for the label source::<site-name>, e.g. goh-web.">
        <TextInput value={source} onChange={(e) => setSource(e.target.value)} maxLength={40} />
      </Field>
      <SitesAndLimit sites={sites} onSites={setSites} limit={limit} onLimit={setLimit} />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!name.trim() || !source.trim() || pending}>
          Create key
        </Button>
      </DialogActions>
    </DialogBody>
  );
}

const limitProblem = (perHour: number): string | null =>
  !Number.isInteger(perHour) || perHour < 1 || perHour > 500
    ? "Reports per hour: a whole number from 1 to 500."
    : null;

function SitesAndLimit({
  sites,
  onSites,
  limit,
  onLimit,
}: {
  sites: string;
  onSites: (text: string) => void;
  limit: string;
  onLimit: (text: string) => void;
}) {
  return (
    <>
      <Field
        label="Sites that may send from a browser"
        hint="One address per line, e.g. https://goh.omeldar.com. Empty: only from a server."
      >
        <textarea
          className={own.sites}
          value={sites}
          onChange={(e) => onSites(e.target.value)}
          rows={3}
          spellCheck={false}
        />
      </Field>
      <Field label="Reports per hour" hint="At most this many an hour through this key (1 to 500).">
        <TextInput
          value={limit}
          onChange={(e) => onLimit(e.target.value)}
          inputMode="numeric"
          maxLength={3}
        />
      </Field>
    </>
  );
}

/** Only what changed, so an untouched form sends nothing. */
export function intakeKeyPatch(
  item: Pick<IntakeKey, "name" | "allowedOrigins" | "limitPerHour">,
  next: { name: string; origins: string[]; limitPerHour: number },
): UpdateIntakeKeyInput {
  const name = next.name.trim();
  const sameSites =
    next.origins.length === item.allowedOrigins.length &&
    next.origins.every((origin, i) => origin === item.allowedOrigins[i]);
  return {
    ...(name !== item.name && { name }),
    ...(!sameSites && { allowedOrigins: next.origins }),
    ...(next.limitPerHour !== item.limitPerHour && { limitPerHour: next.limitPerHour }),
  };
}

function EditKeyForm({ item, onDone }: { item: IntakeKey; onDone: () => void }) {
  const update = useUpdateIntakeKey();
  const toast = useToast();
  const [name, setName] = useState(item.name);
  const [sites, setSites] = useState(item.allowedOrigins.join("\n"));
  const [limit, setLimit] = useState(String(item.limitPerHour));
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const { origins, error: originError } = parseOrigins(sites);
    const perHour = Number(limit);
    const problem = originError ?? limitProblem(perHour);
    if (problem) {
      setError(problem);
      return;
    }
    const patch = intakeKeyPatch(item, { name, origins, limitPerHour: perHour });
    if (Object.keys(patch).length === 0) {
      onDone();
      return;
    }
    setError(null);
    try {
      await update.mutateAsync({ id: item.id, patch });
      toast.show({ message: `Saved ${patch.name ?? item.name}` });
      onDone();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <DialogBody onSubmit={submit}>
      <Field label="Name">
        {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens to change the key */}
        <TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
      </Field>
      <p className={own.fixed}>
        Reports go to {item.projectName ?? "a deleted project"}, labelled source::{item.source}. For another
        project or site name, make a new key.
      </p>
      <SitesAndLimit sites={sites} onSites={setSites} limit={limit} onLimit={setLimit} />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!name.trim() || update.isPending}>
          Save
        </Button>
      </DialogActions>
    </DialogBody>
  );
}

function RevokeActions({ item, onDone }: { item: IntakeKey; onDone: () => void }) {
  const revoke = useRevokeIntakeKey();
  const toast = useToast();
  return (
    <DialogActions>
      <Button onClick={onDone}>Keep it</Button>
      <Button
        variant="danger"
        disabled={revoke.isPending}
        onClick={async () => {
          try {
            await revoke.mutateAsync(item.id);
            toast.show({ message: `Revoked ${item.name}` });
            onDone();
          } catch (failure) {
            toast.show({ tone: "error", message: `Could not revoke ${item.name}. ${errorMessage(failure)}` });
          }
        }}
      >
        Revoke key
      </Button>
    </DialogActions>
  );
}
