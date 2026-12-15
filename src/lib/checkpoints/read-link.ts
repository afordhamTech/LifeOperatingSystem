// The private read-only link: one per account, replaced rather than edited.
import { supabase } from "@/lib/supabase-client";

export type ReadLink = { token: string; created_at: string; last_read_at: string | null };

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 32 random bytes as 43 URL-safe characters. */
export function makeLinkToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

function client() {
  if (!supabase) throw new Error("Life OS isn't connected to its account storage here.");
  return supabase;
}

export async function fetchReadLink(): Promise<ReadLink | null> {
  const { data, error } = await client()
    .from("life_read_links")
    .select("token, created_at, last_read_at")
    .maybeSingle();
  if (error) throw error;
  return (data as ReadLink | null) ?? null;
}

/** Turns off any current link and makes a new one. */
export async function replaceReadLink(userId: string): Promise<ReadLink> {
  const db = client();
  const removed = await db.from("life_read_links").delete().eq("user_id", userId);
  if (removed.error) throw removed.error;
  const { data, error } = await db
    .from("life_read_links")
    .insert({ user_id: userId, token: makeLinkToken() })
    .select("token, created_at, last_read_at")
    .single();
  if (error) throw error;
  return data as ReadLink;
}

export async function turnOffReadLink(userId: string): Promise<void> {
  const { error } = await client().from("life_read_links").delete().eq("user_id", userId);
  if (error) throw error;
}
