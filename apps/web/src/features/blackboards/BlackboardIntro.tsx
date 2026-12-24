import { BLACKBOARD_WEB_URL } from "@organizer/shared";
import { useState } from "react";
import { Dialog, DialogBody } from "../../components/Dialog.tsx";
import { Button } from "../../components/ui.tsx";
import { useAccountProfile, useUpdateProfile } from "../../lib/accountQueries.ts";
import { useAllBlackboards } from "../../lib/blackboards.ts";
import styles from "./BlackboardIntro.module.css";
import boardPicture from "./intro/board.webp";
import claudePicture from "./intro/claude.webp";
import projectPicture from "./intro/project.webp";
import todoPicture from "./intro/todo.webp";

const PAGES = [
  {
    title: "Meet Blackboard",
    text: "A whiteboard for big ideas, in neon ink on dark glass. Put notes, pictures, links and drawings on it, and connect them with arrows that say why.",
    picture: boardPicture,
    alt: "A blackboard with glowing notes, a picture and arrows with labels",
  },
  {
    title: "Start from a todo",
    text: "Every todo now has a Blackboards section. “New blackboard” makes one for that todo and opens it, “Connect” adds one you already have.",
    picture: todoPicture,
    alt: "A todo page with two connected blackboards",
  },
  {
    title: "Link whole projects",
    text: "Link a project here with a project in Blackboard, from either side. Every board you make there then shows up here with a picture, new ones too. Click one to open it.",
    picture: projectPicture,
    alt: "A project page with pictures of its blackboards",
  },
  {
    title: "Yours, and Claude’s if you like",
    text: "Only you see your boards, also in shared projects. Connect Claude and it can read them and add ideas. Sign in with the same omeldar account; new people are let in by hand, so the first time can take a little.",
    picture: claudePicture,
    alt: "The Connect Claude page in Blackboard",
  },
] as const;

/**
 * Introduces Blackboard once per account, on the first visit after it came. Closing it in any way is
 * remembered on the server, so it does not come back on another device.
 */
export function BlackboardIntro() {
  const profile = useAccountProfile();
  const update = useUpdateProfile();
  const [closed, setClosed] = useState(false);
  const due = profile.data?.blackboardIntroSeen === false && !closed;
  // Only where Blackboard is connected and answers.
  const state = useAllBlackboards(due).data?.state;
  if (!due || (state !== "ok" && state !== "no_user")) return null;

  const close = () => {
    setClosed(true);
    // Not saved (offline): it asks again next time.
    update.mutate({ blackboardIntroSeen: true });
  };
  return <IntroDialog onClose={close} />;
}

function IntroDialog({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState(0);
  const last = at === PAGES.length - 1;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="New: Blackboard" hideTitle width={680}>
      {/* All pictures load at once, so the next page is there when it is asked for. */}
      <div className={styles.pictures}>
        {PAGES.map((p, i) => (
          <img key={p.title} src={p.picture} alt={i === at ? p.alt : ""} data-on={i === at || undefined} />
        ))}
      </div>
      <DialogBody>
        <div className={styles.words} aria-live="polite">
          <h2 className={styles.title}>{PAGES[at]?.title}</h2>
          <p className={styles.text}>{PAGES[at]?.text}</p>
        </div>
        <div className={styles.foot}>
          <span className={styles.count}>
            {at + 1} of {PAGES.length}
          </span>
          {at === 0 ? (
            <Button variant="ghost" onClick={onClose}>
              Skip
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setAt(at - 1)}>
              Back
            </Button>
          )}
          {last && <Button onClick={onClose}>Done</Button>}
          {last ? (
            <Button
              key="open"
              variant="primary"
              onClick={() => {
                window.open(BLACKBOARD_WEB_URL, "_blank", "noopener");
                onClose();
              }}
            >
              Open Blackboard
            </Button>
          ) : (
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- Enter leads through the pages
            <Button key="next" variant="primary" autoFocus onClick={() => setAt(at + 1)}>
              Next
            </Button>
          )}
        </div>
      </DialogBody>
    </Dialog>
  );
}
