import {
  type BulkPatch,
  BulkUpdateResult,
  type CreateFeedback,
  MovedTodo,
  type MoveTodo,
  Project,
  type CreateSpace,
  FeedbackResult,
  type NextItem,
  NextUp,
  type SearchHit,
  SearchResult,
  Space,
  Todo,
  TodoPage,
  type TodoStatus,
  type UpdateSpace,
  type UpdateTodo,
} from "@organizer/shared";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { api, apiVoid, currentSpace } from "./api.ts";
import { accountBase, spaceBase } from "./entry.ts";
import { invalidateTodoViews, type TodoListParams } from "./queries.ts";

/** Shared projects and feedback. Managing them always talks to the account itself, never to a space. */

const spacesKey = ["spaces"] as const;

const personal = { personal: true } as const;

/** The shared projects this account can open. */
export const useSpaces = () =>
  useQuery({ queryKey: spacesKey, queryFn: () => api(z.array(Space), "/spaces", personal) });

/** The shared project this tab works in (no data in the account's own tabs). */
export function useCurrentSpace() {
  const id = currentSpace();
  return useQuery({
    queryKey: [...spacesKey, id],
    queryFn: () => api(Space, `/spaces/${id}`, personal),
    enabled: id !== null,
  });
}

/** The address of a shared project (a full page load: its own cache, its own data). */
export const spaceHref = (username: string, space: Pick<Space, "id" | "projectSlug">): string =>
  `${spaceBase(username, space.id)}/${space.projectSlug ? `projects/${encodeURIComponent(space.projectSlug)}` : ""}`;

export function useCreateSpace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSpace) => api(Space, "/spaces", { method: "POST", body: input, ...personal }),
    onSuccess: () => client.invalidateQueries({ queryKey: spacesKey }),
  });
}

export function useUpdateSpace(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateSpace) =>
      api(Space, `/spaces/${id}`, { method: "PATCH", body: input, ...personal }),
    onSuccess: () => client.invalidateQueries({ queryKey: spacesKey }),
  });
}

export function useAddSpaceMember(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (username: string) =>
      api(Space, `/spaces/${id}/members`, { method: "POST", body: { username }, ...personal }),
    onSuccess: () => client.invalidateQueries({ queryKey: spacesKey }),
  });
}

export function useRemoveSpaceMember(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (accountId: number) =>
      apiVoid(`/spaces/${id}/members/${accountId}`, { method: "DELETE", ...personal }),
    onSuccess: () => client.invalidateQueries({ queryKey: spacesKey }),
  });
}

export function useDeleteSpace(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiVoid(`/spaces/${id}`, { method: "DELETE", ...personal }),
    onSuccess: () => client.invalidateQueries({ queryKey: spacesKey }),
  });
}

export const useSendFeedback = () =>
  useMutation({
    mutationFn: (input: CreateFeedback) =>
      api(FeedbackResult, "/feedback", { method: "POST", body: input, ...personal }),
  });

/** A todo of a shared project that is assigned to you, as your own Next up lists it. */
export interface AssignedItem {
  space: Space;
  item: NextItem;
}

const assignedKey = ["assigned"] as const;

/**
 * Todos assigned to you in your shared projects, ranked like Next up (one ranking per project, merged by
 * score: the same scoring on the same day). Only in your own tab; a shared project's tab shows its own.
 */
export function useAssignedToMe() {
  const inOwnTab = currentSpace() === null;
  const spaces = useSpaces();
  const list = inOwnTab ? (spaces.data ?? []) : [];
  const results = useQueries({
    queries: list.map((space) => ({
      queryKey: [...assignedKey, space.id],
      queryFn: () => api(NextUp, "/next", { query: { assignee: "me", limit: 50 }, space: space.id }),
    })),
  });
  const items: AssignedItem[] = results
    .flatMap((result, i) => {
      const space = list[i];
      return space && result.data ? result.data.items.map((item) => ({ space, item })) : [];
    })
    .toSorted((a, b) => b.item.score - a.item.score);
  return { items, isPending: inOwnTab && (spaces.isPending || results.some((r) => r.isPending)) };
}

/** A todo's address inside its shared project (opens that project's tab). */
export const sharedTodoHref = (username: string, spaceId: number, todoId: number): string =>
  `${spaceBase(username, spaceId)}/todos/${todoId}`;

/** Marks a todo of a shared project done or open again from your own tab. */
export function useSetSharedStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ spaceId, todoId, status }: { spaceId: number; todoId: number; status: TodoStatus }) =>
      api(Todo, `/todos/${todoId}`, { method: "PATCH", body: { status }, space: spaceId }),
    onSettled: () =>
      Promise.all([invalidateTodoViews(client), client.invalidateQueries({ queryKey: spacesKey })]),
  });
}

/**
 * One change to several todos of one shared project from your own tab (the selection in "Assigned to
 * you", S5#22): the project's own bulk call, like its own tab would send it.
 */
export function useSharedBulkUpdate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ spaceId, ids, patch }: { spaceId: number; ids: number[]; patch: BulkPatch }) =>
      api(BulkUpdateResult, "/todos/bulk", { method: "POST", body: { ids, patch }, space: spaceId }),
    onSettled: () =>
      Promise.all([invalidateTodoViews(client), client.invalidateQueries({ queryKey: spacesKey })]),
  });
}

/** How a todo of a shared project is named outside it: S7#12 (its number counts per project). */
export const sharedRef = (spaceId: number, todoId: number): string => `S${spaceId}#${todoId}`;

/**
 * Changes a todo of a shared project from your own tab (its status, its planned day), through that
 * project like its own tab would. Planning it there gives it to you when nobody is on it.
 */
export function useUpdateSharedTodo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ spaceId, todoId, patch }: { spaceId: number; todoId: number; patch: UpdateTodo }) =>
      api(Todo, `/todos/${todoId}`, { method: "PATCH", body: patch, space: spaceId }),
    onSettled: () =>
      Promise.all([invalidateTodoViews(client), client.invalidateQueries({ queryKey: spacesKey })]),
  });
}

/** A todo of one of your shared projects, as your own tab shows it next to your own todos. */
export interface SharedTodo {
  space: Space;
  todo: Todo;
}

/** The key that tells a shared todo from your own (ids are counted per project). */
export const sharedKey = (spaceId: number, todoId: number): string => `s${spaceId}-${todoId}`;

/**
 * Todos of your shared projects that are assigned to you, filtered like your own list (one request
 * per project). Only in your own tab; a shared project's tab has them as its own todos.
 */
export function useSharedTodos(params: TodoListParams, enabled = true) {
  const inOwnTab = currentSpace() === null;
  const spaces = useSpaces();
  const list = inOwnTab && enabled ? (spaces.data ?? []) : [];
  const results = useQueries({
    queries: list.map((space) => ({
      queryKey: ["sharedTodos", space.id, params],
      queryFn: () => api(TodoPage, "/todos", { query: { ...params, assignee: "me" }, space: space.id }),
      placeholderData: (previous: TodoPage | undefined) => previous,
    })),
  });
  const items: SharedTodo[] = results.flatMap((result, i) => {
    const space = list[i];
    return space && result.data ? result.data.items.map((todo) => ({ space, todo })) : [];
  });
  return { items, isPending: inOwnTab && enabled && (spaces.isPending || results.some((r) => r.isPending)) };
}

/** A search hit in one of your shared projects. */
export interface SharedHit {
  space: Space;
  hit: SearchHit;
}

/** Searches the todos of your shared projects (your own tab only; one request per project). */
export function useSharedSearch(q: string, enabled = true, limit = 8) {
  const inOwnTab = currentSpace() === null;
  const spaces = useSpaces();
  const list = inOwnTab && enabled && q.length > 0 ? (spaces.data ?? []) : [];
  const results = useQueries({
    queries: list.map((space) => ({
      queryKey: ["sharedSearch", space.id, q, limit],
      queryFn: () => api(SearchResult, "/search", { query: { q, kinds: ["todo"], limit }, space: space.id }),
      placeholderData: (previous: SearchResult | undefined) => previous,
    })),
  });
  const items: SharedHit[] = results.flatMap((result, i) => {
    const space = list[i];
    return space && result.data ? result.data.items.map((hit) => ({ space, hit })) : [];
  });
  return { items, isPending: results.some((r) => r.isPending) };
}

/** Your own projects, also inside a shared project's tab (to move a todo back to them). */
export const useOwnProjects = (enabled: boolean) =>
  useQuery({
    queryKey: ["own-projects"],
    queryFn: () => api(z.array(Project), "/projects", personal),
    enabled,
  });

/** Where a moved todo lives now: its shared project's tab, or your own todos. */
export const movedTodoHref = (username: string, moved: Pick<MovedTodo, "spaceId" | "todo">): string =>
  moved.spaceId === null
    ? `${accountBase(username)}/todos/${moved.todo.id}`
    : sharedTodoHref(username, moved.spaceId, moved.todo.id);

/**
 * Moves a todo to another place (a shared project, or your own todos): it is copied there and this one
 * is marked done. Sent from the tab the todo is in.
 */
export function useMoveTodo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ todoId, ...input }: MoveTodo & { todoId: number }) =>
      api(MovedTodo, `/todos/${todoId}/move`, { method: "POST", body: input }),
    onSettled: () => client.invalidateQueries(),
  });
}
