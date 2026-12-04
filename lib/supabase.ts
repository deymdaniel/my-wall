import { createClient } from "@supabase/supabase-js";
import { FEED_SIZE, POST_FIELDS, type Post } from "./wall";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export function createPublicClient() {
  if (!url || !key) return null;

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function readFeed(client: NonNullable<ReturnType<typeof createPublicClient>>) {
  return client
    .from("posts")
    .select(POST_FIELDS)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(FEED_SIZE)
    .returns<Post[]>();
}
