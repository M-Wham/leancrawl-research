import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB");
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB");
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// This check can be removed, it is just for tutorial purposes
export const hasEnvVars =
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
