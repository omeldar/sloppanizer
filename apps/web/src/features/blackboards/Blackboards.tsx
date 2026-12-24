import { type Blackboard, type BlackboardProject, BLACKBOARD_WEB_URL } from "@organizer/shared";
import { useState } from "react";
import { useToast } from "../../components/toast/ToastProvider.tsx";
import { Button } from "../../components/ui.tsx";
import { errorMessage } from "../../lib/api.ts";
import {
  type BoardOwner,
  useAddBlackboard,
  useAllBlackboards,
  useBlackboardProjects,
  useBlackboardPreview,
  useBlackboards,
  useDisconnectBlackboard,
  useLinkBlackboardProject,
} from "../../lib/blackboards.ts";
import { relativeTime } from "../../lib/format.ts";
import styles from "./Blackboards.module.css";

function Preview({ board }: { board: Blackboard }) {
  const url = useBlackboardPreview(board).data;
  return (
    <span className={styles.pane}>
      {url ? <img src={url} alt="" /> : board.count === 0 ? <span>Empty</span> : null}
    </span>
  );
}

/** Links a whole Blackboard project, so its boards (new ones too) show up here by themselves. */
function ProjectPicker({
  owner,
  linked,
  onDone,
}: {
  owner: BoardOwner;
  linked: BlackboardProject[];
  onDone: () => void;
}) {
  const list = useBlackboardProjects(true);
  const link = useLinkBlackboardProject(owner);
  const toast = useToast();
  if (list.isPending) return <p className={styles.note}>Loading your Blackboard projects</p>;
  const projects = (list.data?.projects ?? []).filter((p) => !linked.some((l) => l.id === p.id));
  if (projects.length === 0) {
    return (
      <p className={styles.note}>
        There is no other project in Blackboard.{" "}
        <a href={BLACKBOARD_WEB_URL} target="_blank" rel="noopener noreferrer">
          Open Blackboard
        </a>{" "}
        to make one.
      </p>
    );
  }
  return (
    <div className={styles.panel}>
      <select
        className={styles.pick}
        aria-label="Blackboard project to link"
        value=""
        disabled={link.isPending}
        onChange={(event) =>
          link.mutate(
            { project: event.target.value, on: true },
            {
              onSuccess: onDone,
              onError: (error) =>
                toast.show({
                  tone: "error",
                  message: `Could not link the Blackboard project. ${errorMessage(error)}`,
                }),
            },
          )
        }
      >
        <option value="" disabled>
          Choose a Blackboard project
        </option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.link ? `${p.name} (now linked to ${p.link.label})` : p.name}
          </option>
        ))}
      </select>
      <p className={styles.note}>All its boards show up here then, also the ones you add later.</p>
    </div>
  );
}

/** The whiteboards (blackboard.omeldar.com) connected to a todo or project: look, open, make, connect. */
export function Blackboards({ owner, title }: { owner: BoardOwner; title: string }) {
  const list = useBlackboards(owner);
  const add = useAddBlackboard(owner);
  const disconnect = useDisconnectBlackboard(owner);
  const link = useLinkBlackboardProject(owner);
  const [open, setOpen] = useState<"board" | "project" | null>(null);
  const picking = open === "board";
  const all = useAllBlackboards(picking);
  const toast = useToast();

  // Not connected to Blackboard (or an account without omeldar): nothing to show.
  if (!list.data || list.data.state === "off") return null;
  const { state, boards, projects = [] } = list.data;
  const failed = (what: string) => (error: unknown) =>
    toast.show({ tone: "error", message: `${what} ${errorMessage(error)}` });

  const create = () => {
    // Opened with the click, or the browser blocks it as a popup; it gets its address when the board is there.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    add.mutate(
      { title },
      {
        onSuccess: (board) => {
          if (tab) tab.location.replace(board.url);
        },
        onError: (error) => {
          tab?.close();
          failed("Could not make the blackboard.")(error);
        },
      },
    );
  };

  const connected = new Set(boards.map((b) => b.id));
  const others = (all.data?.boards ?? []).filter((b) => !connected.has(b.id));

  return (
    <section className={styles.section} aria-label="Blackboards">
      <div className={styles.head}>
        <h2 className={styles.title}>Blackboards</h2>
        {state === "ok" && (
          <>
            <Button size="sm" disabled={add.isPending} onClick={create}>
              New blackboard
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={picking}
              onClick={() => setOpen(picking ? null : "board")}
            >
              Connect
            </Button>
            {owner.kind === "projects" && (
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={open === "project"}
                onClick={() => setOpen(open === "project" ? null : "project")}
              >
                Link a Blackboard project
              </Button>
            )}
          </>
        )}
      </div>
      {state === "no_user" && (
        <p className={styles.note}>
          Plan on a whiteboard:{" "}
          <a href={BLACKBOARD_WEB_URL} target="_blank" rel="noopener noreferrer">
            open Blackboard once
          </a>{" "}
          and sign in, then you can connect boards here.
        </p>
      )}
      {state === "unavailable" && <p className={styles.note}>Blackboard does not answer right now.</p>}
      {projects.length > 0 && (
        <ul className={styles.links}>
          {projects.map((p) => (
            <li key={p.id}>
              Linked to{" "}
              <a href={p.url} target="_blank" rel="noopener noreferrer">
                {p.name}
              </a>{" "}
              in Blackboard
              <button
                type="button"
                className={styles.remove}
                aria-label={`Unlink the Blackboard project ${p.name}`}
                disabled={link.isPending}
                onClick={() =>
                  link.mutate(
                    { project: p.id, on: false },
                    { onError: failed("Could not unlink the Blackboard project.") },
                  )
                }
              >
                Unlink
              </button>
            </li>
          ))}
        </ul>
      )}
      {open === "project" && <ProjectPicker owner={owner} linked={projects} onDone={() => setOpen(null)} />}
      {picking &&
        (all.isPending ? (
          <p className={styles.note}>Loading your blackboards</p>
        ) : others.length === 0 ? (
          <p className={styles.note}>There is no other blackboard to connect.</p>
        ) : (
          <select
            className={styles.pick}
            aria-label="Blackboard to connect"
            value=""
            disabled={add.isPending}
            onChange={(event) =>
              add.mutate(
                { board: event.target.value },
                {
                  onSuccess: () => setOpen(null),
                  onError: failed("Could not connect the blackboard."),
                },
              )
            }
          >
            <option value="" disabled>
              Choose a blackboard
            </option>
            {others.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
        ))}
      {boards.length > 0 && (
        <ul className={styles.boards}>
          {boards.map((board) => (
            <li key={board.id} className={styles.board}>
              <a href={board.url} target="_blank" rel="noopener noreferrer" className={styles.open}>
                <Preview board={board} />
                <span className={styles.name}>{board.title}</span>
              </a>
              <span className={styles.foot}>
                <span>{relativeTime(board.updatedAt)}</span>
                {board.direct && (
                  <button
                    type="button"
                    className={styles.remove}
                    aria-label={`Disconnect the blackboard ${board.title}`}
                    onClick={() =>
                      disconnect.mutate(board.id, { onError: failed("Could not disconnect the blackboard.") })
                    }
                  >
                    Disconnect
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
