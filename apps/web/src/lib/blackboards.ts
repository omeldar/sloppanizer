import { type AddBlackboard, Blackboard, BlackboardList, BlackboardProjectList } from "@organizer/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiFile, apiVoid } from "./api.ts";

/** What boards can be connected to; also the path of their API. */
export type BoardOwner = { kind: "todos" | "projects"; id: number };

const key = (owner: BoardOwner) => ["blackboards", owner.kind, owner.id] as const;

/** The boards connected to a todo or project. Asked again when you come back from the board's tab. */
export const useBlackboards = (owner: BoardOwner) =>
  useQuery({
    queryKey: key(owner),
    queryFn: () => api(BlackboardList, `/${owner.kind}/${owner.id}/blackboards`),
    staleTime: 5_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

/** All your boards, for "Connect". */
export const useAllBlackboards = (enabled: boolean) =>
  useQuery({
    queryKey: ["blackboards", "all"] as const,
    queryFn: () => api(BlackboardList, "/blackboards"),
    enabled,
    retry: false,
  });

/** Your projects in Blackboard, for "Link a project". */
export const useBlackboardProjects = (enabled: boolean) =>
  useQuery({
    queryKey: ["blackboards", "projects"] as const,
    queryFn: () => api(BlackboardProjectList, "/blackboards/projects"),
    enabled,
    retry: false,
  });

/** Links a whole Blackboard project to a project here, or takes the link off. */
export function useLinkBlackboardProject(owner: BoardOwner) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ project, on }: { project: string; on: boolean }) =>
      apiVoid(`/projects/${owner.id}/blackboard-projects/${project}`, { method: on ? "POST" : "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["blackboards"] }),
  });
}

export function useAddBlackboard(owner: BoardOwner) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AddBlackboard) =>
      api(Blackboard, `/${owner.kind}/${owner.id}/blackboards`, { method: "POST", body }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["blackboards"] }),
  });
}

export function useDisconnectBlackboard(owner: BoardOwner) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (board: string) =>
      apiVoid(`/${owner.kind}/${owner.id}/blackboards/${board}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["blackboards"] }),
  });
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () => reject(new Error("Could not read the picture.")));
    reader.readAsDataURL(blob);
  });

/** A board's picture; `rev` changes with the board. */
export const useBlackboardPreview = (board: Blackboard) =>
  useQuery({
    queryKey: ["blackboardPreview", board.id, board.rev] as const,
    queryFn: async () => dataUrl((await apiFile(`/blackboards/${board.id}/preview`)).blob),
    enabled: board.count > 0,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
