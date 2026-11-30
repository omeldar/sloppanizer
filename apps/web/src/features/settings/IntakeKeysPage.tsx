import { IntakeOrigin, IntakeSource, type IntakeKey, MAX_INTAKE_KEYS } from "@organizer/shared";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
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
import { createIntakeKey, intakeEndpoint, useIntakeKeys, useRevokeIntakeKey } from "../../lib/intake.ts";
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
 * project. Made, listed and revoked here (browser session only, like API tokens).
 */
export function IntakeKeysPage() {
  return (
    <SessionOnly>
      <IntakeKeysView />
    </SessionOnly>
  );
}

function IntakeKeysView() {
  const keys = useIntakeKeys();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [revoking, setRevoking] = useState<IntakeKey | null>(null);
  const all = keys.data ?? [];
  const active = all.filter((k) => k.revokedAt === null && k.projectName !== null);
  const inactive = all.filter((k) => !(k.revokedAt === null && k.projectName !== null));
  useKeys([{ keys: "a", run: () => setCreating(true), label: "New intake key", group: "Intake keys" }]);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Intake keys"
        meta={keys.data ? `${active.length} active` : undefined}
        actions={
          <Button
            variant="primary"
            hint="a"
            onClick={() => setCreating(true)}
            disabled={active.length >= MAX_INTAKE_KEYS}
          >
            New intake key
          </Button>
        }
      />
      <p className={styles.intro}>
        Your other websites can send bug reports and feature requests into one of your projects. A key can
        only add a todo to its project, from the sites you list, a few times an hour. What visitors write is
        kept as plain text, and reports never get the agent label: read them, then add it yourself.
      </p>

      {created && <CreatedPanel created={created} onClose={() => setCreated(null)} />}

      {keys.isPending && <Loading />}
      {keys.isError && <ErrorState error={keys.error} onRetry={() => void keys.refetch()} />}
      {keys.data && active.length === 0 && (
        <EmptyState>
          No intake keys. Choose New intake key to put a report form on one of your sites.
        </EmptyState>
      )}
      {active.length > 0 && <KeyTable label="Active intake keys" items={active} onRevoke={setRevoking} />}
      {inactive.length > 0 && (
        <details className={styles.inactive}>
          <summary className={styles.summary}>Revoked ({inactive.length})</summary>
          <KeyTable label="Revoked intake keys" items={inactive} />
        </details>
      )}

      <Dialog open={creating} onOpenChange={setCreating} title="New intake key" width={520}>
        {creating && (
          <NewKeyForm
            onCancel={() => setCreating(false)}
            onCreated={(next) => {
              setCreating(false);
              setCreated(next);
            }}
          />
        )}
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
  onRevoke,
}: {
  label: string;
  items: IntakeKey[];
  onRevoke?: (item: IntakeKey) => void;
}) {
  return (
    <ol className={`${styles.bay} ${own.bay}`} aria-label={label}>
      <li className={styles.header} aria-hidden="true">
        <span>Name</span>
        <span>Starts with</span>
        <span>Project</span>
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
          <span className={own.cell}>{item.projectName ?? "Deleted project"}</span>
          <span className={own.cell} title={item.allowedOrigins.join("\n") || undefined}>
            {item.allowedOrigins.length === 0
              ? "Servers only"
              : item.allowedOrigins.map((o) => o.replace(/^https?:\/\//, "")).join(", ")}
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
          <span className={styles.actions}>
            {onRevoke && (
              <Button size="sm" variant="ghost" onClick={() => onRevoke(item)}>
                Revoke
              </Button>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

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
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (created: Created) => void;
}) {
  const client = useQueryClient();
  const projects = useOwnProjects(true);
  const open = (projects.data ?? []).filter((p) => p.archivedAt === null);
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [source, setSource] = useState("");
  const [sites, setSites] = useState("");
  const [limit, setLimit] = useState("30");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = projectId ?? open[0]?.id ?? null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const site = IntakeSource.safeParse(source);
    const { origins, error: originError } = parseOrigins(sites);
    const perHour = Number(limit);
    const problem = !site.success
      ? (site.error.issues[0]?.message ?? "Check the site name.")
      : originError
        ? originError
        : !Number.isInteger(perHour) || perHour < 1 || perHour > 500
          ? "Reports per hour: a whole number from 1 to 500."
          : chosen === null
            ? "Make a project first."
            : null;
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
      <Field label="Site name" hint="Short, for the label source::<site-name>, e.g. goh-web.">
        <TextInput value={source} onChange={(e) => setSource(e.target.value)} maxLength={40} />
      </Field>
      <Field
        label="Sites that may send from a browser"
        hint="One address per line, e.g. https://goh.omeldar.com. Empty: only from a server."
      >
        <textarea
          className={own.sites}
          value={sites}
          onChange={(e) => setSites(e.target.value)}
          rows={3}
          spellCheck={false}
        />
      </Field>
      <Field label="Reports per hour" hint="At most this many an hour through this key (1 to 500).">
        <TextInput
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
          inputMode="numeric"
          maxLength={3}
        />
      </Field>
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
