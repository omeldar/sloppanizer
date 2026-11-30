import {
  CreatedIntakeKey,
  type CreateIntakeKeyInput,
  IntakeKey,
  type UpdateIntakeKeyInput,
} from "@organizer/shared";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { api, apiVoid } from "./api.ts";
import { apiUrl } from "./config.ts";

/** Intake keys (#60): managed from the session, always the account's own (never a shared project's). */

const intakeKeysKey = ["intakeKeys"] as const;

/** `enabled` false outside the browser session (a token gets 403 here). */
export const useIntakeKeys = (enabled = true) =>
  useQuery({ queryKey: intakeKeysKey, queryFn: () => api(z.array(IntakeKey), "/intake-keys"), enabled });

/**
 * Creates a key. Not a mutation hook on purpose: the raw key must stay in the caller's component state,
 * never in the query or mutation cache (like API tokens).
 */
export async function createIntakeKey(
  client: QueryClient,
  input: CreateIntakeKeyInput,
): Promise<CreatedIntakeKey> {
  const created = await api(CreatedIntakeKey, "/intake-keys", { method: "POST", body: input });
  void client.invalidateQueries({ queryKey: intakeKeysKey });
  return created;
}

export function useRevokeIntakeKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiVoid(`/intake-keys/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: intakeKeysKey }),
  });
}

/** The address of the public endpoint other websites post to, absolute (it goes into their pages). */
export const intakeEndpoint = (): string => new URL(apiUrl("/intake"), window.location.origin).href;

/** Changes an active key's name, sites or limit per hour (S5#23); its project and site name stay. */
export function useUpdateIntakeKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: UpdateIntakeKeyInput }) =>
      api(IntakeKey, `/intake-keys/${id}`, { method: "PATCH", body: patch }),
    onSuccess: () => client.invalidateQueries({ queryKey: intakeKeysKey }),
  });
}
