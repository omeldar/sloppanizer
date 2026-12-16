import type { Notification } from "@organizer/shared";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useCurrentAccount } from "../../app/account.tsx";
import { Dialog, DialogActions, DialogBody } from "../../components/Dialog.tsx";
import { Popover } from "../../components/Popover.tsx";
import { Button } from "../../components/ui.tsx";
import { currentSpace } from "../../lib/api.ts";
import { accountBase } from "../../lib/entry.ts";
import { absoluteTime, relativeTime } from "../../lib/format.ts";
import { useMarkNotifications, useNotifications } from "../../lib/notifications.ts";
import { sharedTodoHref } from "../../lib/spaces.ts";
import styles from "./Notifications.module.css";

const WHAT: Record<Notification["kind"], string> = {
  assigned: "assigned it to you",
  mentioned: "mentioned you",
  commented: "commented",
  action_needed: "needs you to act",
  report_done: "marked your report done",
};

type Report = NonNullable<Notification["report"]>;

const REPORT_NAME: Record<Report["kind"], string> = { bug: "bug report", feature: "feature request" };

/**
 * The bell in the top bar: unread count, and the newest notifications (assigned, mentioned, comments,
 * action needed, a report you sent marked done). Opening one marks it read and goes to the todo (a shared
 * one in its project's tab); a done report opens what you sent instead (S5#21), since its todo lives in
 * the admins' Sloppanizer project.
 */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const list = useNotifications();
  const mark = useMarkNotifications();
  const account = useCurrentAccount();
  const [report, setReport] = useState<Report | null>(null);
  const unread = list.data?.unreadCount ?? 0;
  const items = list.data?.items ?? [];

  const read = (n: Notification) => {
    setOpen(false);
    if (n.readAt === null) mark.mutate({ ids: [n.id] });
  };

  return (
    <>
      <Popover
        open={open}
        onOpenChange={setOpen}
        align="end"
        className={styles.popover}
        trigger={
          <button
            type="button"
            className={styles.bell}
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 8a5 5 0 0 1 10 0c0 4 1.5 5.5 2 6H3c.5-.5 2-2 2-6zM8 16.5a2 2 0 0 0 4 0" />
            </svg>
            {unread > 0 && <span className={styles.badge}>{unread > 99 ? "99+" : unread}</span>}
          </button>
        }
      >
        <div className={styles.panel} aria-label="Notifications" role="region">
          <div className={styles.head}>
            <span className={styles.title}>Notifications</span>
            {unread > 0 && (
              <button type="button" className={styles.markAll} onClick={() => mark.mutate({ all: true })}>
                Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className={styles.empty}>
              Nothing yet. You hear here when someone assigns you a shared todo, mentions you with
              @your-username, comments on a todo of yours or marks one "action needed", and when a bug report
              or feature request you sent is done.
            </p>
          ) : (
            <ul className={styles.list}>
              {items.map((n) => (
                <li key={n.id} data-unread={n.readAt === null || undefined} data-kind={n.kind}>
                  {n.report ? (
                    <ReportButton
                      notification={n}
                      report={n.report}
                      onOpen={(sent) => {
                        read(n);
                        setReport(sent);
                      }}
                    />
                  ) : (
                    <NotificationLink
                      notification={n}
                      username={account?.username ?? ""}
                      onOpen={() => read(n)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Popover>
      <ReportDialog report={report} onClose={() => setReport(null)} />
    </>
  );
}

/** A done report in the list: what it was, in the user's own words; opens the full text. */
function ReportButton({
  notification: n,
  report,
  onOpen,
}: {
  notification: Notification;
  report: Report;
  onOpen: (report: Report) => void;
}) {
  return (
    <button type="button" className={styles.item} onClick={() => onOpen(report)}>
      <span className={styles.line}>
        <span className={styles.actor}>{n.actor}</span> marked your {REPORT_NAME[report.kind]} done
        <span className={styles.when}> · {relativeTime(n.createdAt)}</span>
      </span>
      <span className={styles.todo}>
        <span className={styles.todoTitle}>{report.title}</span>
      </span>
      {report.description && <span className={styles.excerpt}>{report.description}</span>}
    </button>
  );
}

/** What the user sent, as they wrote it: title, description, where and when (S5#21). Plain text. */
function ReportDialog({ report, onClose }: { report: Report | null; onClose: () => void }) {
  const name = report ? REPORT_NAME[report.kind] : "";
  return (
    <Dialog
      open={report !== null}
      onOpenChange={(open) => !open && onClose()}
      title={report ? `Your ${name} is done` : ""}
      description={report ? `Thanks for sending it. This is the ${name} as you sent it.` : undefined}
      width={520}
    >
      {report && (
        <DialogBody label="What you sent">
          <p className={styles.reportTitle}>{report.title}</p>
          {report.description ? (
            <p className={styles.reportText}>{report.description}</p>
          ) : (
            <p className={styles.reportNone}>No description.</p>
          )}
          <p className={styles.reportMeta}>
            Sent {absoluteTime(report.sentAt)}
            {report.page ? ` from ${report.page}` : ""}
          </p>
          <DialogActions>
            <Button variant="primary" onClick={onClose}>
              Close
            </Button>
          </DialogActions>
        </DialogBody>
      )}
    </Dialog>
  );
}

function NotificationLink({
  notification: n,
  username,
  onOpen,
}: {
  notification: Notification;
  username: string;
  onOpen: () => void;
}) {
  const body = (
    <>
      <span className={styles.line}>
        <span className={styles.actor}>{n.actor}</span> {WHAT[n.kind]}
        <span className={styles.when}> · {relativeTime(n.createdAt)}</span>
      </span>
      <span className={styles.todo}>
        {n.space && <span className={styles.space}>{n.space.name}</span>}
        <span className={styles.todoTitle}>{n.todo.title}</span>
      </span>
      {n.excerpt && <span className={styles.excerpt}>{n.excerpt}</span>}
    </>
  );
  // The todo lives in one place: your own todos, or a shared project. In the tab of that place the link
  // stays in the tab; from any other tab it opens that place's tab (S5#19: an own todo opened from a
  // shared project's tab used to look for it in the shared project).
  const where = n.space?.id ?? null;
  if (where !== currentSpace()) {
    const href =
      where === null
        ? `${accountBase(username)}/todos/${n.todo.id}`
        : sharedTodoHref(username, where, n.todo.id);
    return (
      <a className={styles.item} href={href} onClick={onOpen}>
        {body}
      </a>
    );
  }
  return (
    <Link className={styles.item} to="/todos/$id" params={{ id: String(n.todo.id) }} onClick={onOpen}>
      {body}
    </Link>
  );
}
