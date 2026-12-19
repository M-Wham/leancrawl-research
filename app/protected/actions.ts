"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { PostgrestError } from "@supabase/supabase-js";
import { createAuthedClient } from "@/lib/supabase/server";
import { QUERY_MAX_LENGTH, QUERY_MIN_LENGTH, SCHEDULES } from "@/lib/runs";

export interface ActionState {
  error?: string;
  saved?: boolean;
}

const querySchema = z
  .string()
  .trim()
  .min(QUERY_MIN_LENGTH, `Enter a question of at least ${QUERY_MIN_LENGTH} characters.`)
  .max(QUERY_MAX_LENGTH, `Keep it under ${QUERY_MAX_LENGTH} characters.`);

/** Usage limits come from DB triggers with a readable message (hint `limit_*`). */
function toActionError(error: PostgrestError, action: string, fallback: string): ActionState {
  if (error.hint?.startsWith("limit_")) return { error: error.message };
  console.error(`${action}:`, error);
  return { error: fallback };
}

/** Queues a research run. The homelab worker picks it up. */
export async function createRun(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = querySchema.safeParse(formData.get("query"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createAuthedClient();

  const { data, error } = await supabase
    .from("research_runs")
    .insert({ query: parsed.data })
    .select("id")
    .single();

  if (error) return toActionError(error, "createRun", "Could not queue the run. Try again.");
  redirect(`/protected/runs/${data.id}`);
}

const scheduleSchema = z.enum(SCHEDULES);

/** Saves a query to re-run on a schedule (queued hourly by n8n). */
export async function saveQuery(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const query = querySchema.safeParse(formData.get("query"));
  const schedule = scheduleSchema.safeParse(formData.get("schedule"));
  if (!query.success) return { error: query.error.issues[0].message };
  if (!schedule.success) return { error: "Pick daily or weekly." };

  const supabase = await createAuthedClient();

  const { error } = await supabase
    .from("saved_queries")
    .insert({ query: query.data, schedule: schedule.data });
  if (error) return toActionError(error, "saveQuery", "Could not save the schedule. Try again.");
  revalidatePath("/protected");
  return { saved: true };
}

/** Deletes one of the user's saved queries. RLS limits it to their own rows. */
export async function deleteSavedQuery(formData: FormData): Promise<void> {
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return;

  const supabase = await createAuthedClient();
  await supabase.from("saved_queries").delete().eq("id", id.data);
  revalidatePath("/protected");
}
