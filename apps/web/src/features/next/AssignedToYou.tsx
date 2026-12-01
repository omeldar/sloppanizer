import {
  type BulkPatch,
  isEnded,
  PRIORITIES,
  PRIORITY_SCOPE,
  type Todo,
  type TodoStatus,
} from "@organizer/shared";
import { useState } from "react";
import { StripRow } from "../../components/strip/StripRow.tsx";
import stripStyles from "../../components/strip/Strip.module.css";
import barStyles from "../../components/strip/SelectionBar.module.css";
import { Menu, type MenuItem } from "../../components/Menu.tsx";
import { useToast } from "../../components/toast/ToastProvider.tsx";
import { Button } from "../../components/ui.tsx";
import { useCurrentAccount } from "../../app/account.tsx";
import { useKeys } from "../../keyboard/KeyboardProvider.tsx";
import { errorMessage } from "../../lib/api.ts";
import {
  type AssignedItem,
  sharedKey,
  sharedRef,
  sharedTodoHref,
  useAssignedToMe,
  useSetSharedStatus,
  useSharedBulkUpdate,
} from "../../lib/spaces.ts";
import { todoCount, undoCalls } from "../todos/useBulkActions.ts";

const STATUSES: { status: TodoStatus; label: string; text: string }[] = [
  { status: "open", label: "Open", text: "open" },
  { status: "in_progress", label: "In progress", text: "in progress" },
  { status: "blocked", label: "Blocked", text: "blocked" },
  { status: "done", label: "Done", text: "done" },
  { status: "closed", label: "Closed", text: "closed" },
];

/**
 * Next up in your own tab: the open todos assigned to you in shared projects, ranked like the rest,
 * each with the project it comes from and its number there (S7#3). A title opens the todo in that
 * project's tab, where every change is made; the round done button marks it done right here (in the
 * project, with undo). The box selects it like in your own lists (S5#22): the bar above changes the
 * status or priority of every selected todo, one bulk call per project.
 */
export function AssignedToYou() {
  const { items } = useAssignedToMe();
  const account = useCurrentAccount();
  const setStatus = useSetSharedStatus();
  const toast = useToast();
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const keys = items.map(({ space, item }) => sharedKey(space.id, item.todo.id));
  // Todos that left the list (done, unassigned) no longer count.
  const checkedItems = items.filter(({ space, item }) => checked.has(sharedKey(space.id, item.todo.id)));
  const clear = () => {
    setChecked(new Set());
    setAnchor(null);
  };
  useKeys([{ keys: "Escape", run: clear, label: "Clear the selection", group: "List" }], {
    enabled: checkedItems.length > 0,
  });
  if (items.length === 0 || !account) return null;

  /** A click on a box toggles it; with shift it sets every row from the last clicked one to this one. */
  const check = (key: string, range: boolean) => {
    const from = anchor === null ? -1 : keys.indexOf(anchor);
    const to = keys.indexOf(key);
    const next = new Set(checked);
    if (range && from !== -1 && to !== -1) {
      const on = !checked.has(key);
      for (const k of keys.slice(Math.min(from, to), Math.max(from, to) + 1)) {
        if (on) next.add(k);
        else next.delete(k);
      }
    } else if (next.has(key)) next.delete(key);
    else next.add(key);
    setChecked(next);
    setAnchor(key);
  };

  const change = async (spaceId: number, todo: Todo, status: TodoStatus): Promise<boolean> => {
    try {
      await setStatus.mutateAsync({ spaceId, todoId: todo.id, status });
      return true;
    } catch (error) {
      toast.show({ tone: "error", message: `Could not change "${todo.title}". ${errorMessage(error)}` });
      return false;
    }
  };

  const toggle = async (spaceId: number, todo: Todo) => {
    const previous = todo.status;
    const next: TodoStatus = isEnded(previous) ? "open" : "done";
    if (!(await change(spaceId, todo, next))) return;
    toast.show({
      message: next === "done" ? `Marked "${todo.title}" done` : `Reopened "${todo.title}"`,
      action: { label: "Undo", run: () => void change(spaceId, todo, previous) },
    });
  };

  return (
    <section className={stripStyles.groupLead} aria-label="Assigned to you">
      <h2 className={stripStyles.groupTitle}>
        Assigned to you <span className={stripStyles.groupCount}>{items.length}</span>
      </h2>
      {checkedItems.length > 0 && (
        <SharedSelectionBar
          items={checkedItems}
          total={items.length}
          onSelectAll={() => setChecked(new Set(keys))}
          onClear={clear}
        />
      )}
      <ol className={stripStyles.bay} aria-label="Todos assigned to you in shared projects">
        {items.map(({ space, item }) => {
          const key = sharedKey(space.id, item.todo.id);
          return (
            <StripRow
              key={key}
              todo={item.todo}
              reasons={item.reasons}
              score={item.score}
              collapseOnDone
              checked={checked.has(key)}
              onCheck={(range) => check(key, range)}
              source={{
                name: space.name,
                color: space.color,
                href: sharedTodoHref(account.username, space.id, item.todo.id),
                ref: sharedRef(space.id, item.todo.id),
              }}
              onToggleDone={(todo) => void toggle(space.id, todo)}
            />
          );
        })}
      </ol>
    </section>
  );
}

/**
 * The bar over "Assigned to you" while todos are checked: how many, select all, clear (Esc), done,
 * status and priority. Labels, people and projects belong to each shared project, so those changes
 * stay in its own tab. Each change is one bulk call per project, with one undo for all of them.
 */
function SharedSelectionBar({
  items,
  total,
  onSelectAll,
  onClear,
}: {
  items: readonly AssignedItem[];
  total: number;
  onSelectAll: () => void;
  onClear: () => void;
}) {
  const bulk = useSharedBulkUpdate();
  const toast = useToast();
  const them = todoCount(items.length);

  /** The todos per project, in list order. */
  const bySpace = () => {
    const groups = new Map<number, Todo[]>();
    for (const { space, item } of items) groups.set(space.id, [...(groups.get(space.id) ?? []), item.todo]);
    return groups;
  };

  const send = async (calls: { spaceId: number; ids: number[]; patch: BulkPatch }[]) => {
    // One after the other, like the bulk changes in your own lists.
    for (const call of calls) {
      // oxlint-disable-next-line no-await-in-loop -- in order, see above
      await bulk.mutateAsync(call);
    }
  };

  const run = async (patch: BulkPatch, message: string) => {
    const groups = bySpace();
    const calls = [...groups].map(([spaceId, todos]) => ({ spaceId, ids: todos.map((t) => t.id), patch }));
    try {
      await send(calls);
    } catch (error) {
      toast.show({ tone: "error", message: `Could not change the todos. ${errorMessage(error)}` });
      return;
    }
    const undo = [...groups].flatMap(([spaceId, todos]) =>
      undoCalls(todos, patch).map(({ ids, patch: back }) => ({ spaceId, ids, patch: back })),
    );
    onClear();
    toast.show({
      message,
      action: {
        label: "Undo",
        run: () =>
          void send(undo).catch((error: unknown) =>
            toast.show({ tone: "error", message: `Could not undo it. ${errorMessage(error)}` }),
          ),
      },
    });
  };

  const statusItems: MenuItem[] = STATUSES.map(({ status, label, text }) => ({
    label,
    run: () => void run({ status }, status === "done" ? `Marked ${them} done` : `Set ${them} to ${text}`),
  }));
  const priorityItems: MenuItem[] = PRIORITIES.map((priority) => ({
    label: priority[0]?.toUpperCase() + priority.slice(1),
    run: () =>
      void run({ addLabels: [`${PRIORITY_SCOPE}::${priority}`] }, `Set priority ${priority} on ${them}`),
  }));

  return (
    <div className={barStyles.bar} role="toolbar" aria-label="Selected shared todos">
      <span className={barStyles.count} aria-live="polite">
        {items.length} selected
      </span>
      {items.length < total && (
        <Button variant="ghost" size="sm" onClick={onSelectAll}>
          Select all {total}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={onClear} hint="Escape">
        Clear
      </Button>
      <span className={barStyles.divider} aria-hidden="true" />
      <Button variant="primary" size="sm" onClick={() => void run({ status: "done" }, `Marked ${them} done`)}>
        Done
      </Button>
      <Menu
        label="Status"
        items={statusItems}
        trigger={
          <Button size="sm" aria-haspopup="menu">
            Status
          </Button>
        }
      />
      <Menu
        label="Priority"
        items={priorityItems}
        trigger={
          <Button size="sm" aria-haspopup="menu">
            Priority
          </Button>
        }
      />
    </div>
  );
}
