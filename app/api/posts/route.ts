import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import {
  ALT_LIMIT, characterCount, MAX_PHOTO_BYTES, MESSAGE_LIMIT, PHOTO_BUCKET,
  PHOTO_FORMATS, POST_FIELDS, STORED_PHOTO_BYTES,
} from "@/lib/wall";

export const runtime = "nodejs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bodyLimit = MAX_PHOTO_BYTES + 16 * 1024;

class BodyTooLarge extends Error {}

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

async function readForm(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing request body");

  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > bodyLimit) {
        await reader.cancel();
        throw new BodyTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return new Response(new Uint8Array(Buffer.concat(chunks)), {
    headers: { "Content-Type": request.headers.get("content-type") ?? "" },
  }).formData();
}

async function normalizePhoto(file: File) {
  const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 24_000_000 });
  const { format, pages } = await image.metadata();
  if (!format || !["jpeg", "png", "webp"].includes(format) || (pages ?? 1) > 1) return null;

  const result = await image
    .rotate()
    .resize({ width: 1440, height: 1440, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
  return result.byteLength <= STORED_PHOTO_BYTES ? result : null;
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return failure("Open My Wall directly to share a note.", 403);
  }
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) {
    return failure("Use the Wall composer to share a note.", 415);
  }
  if (Number(request.headers.get("content-length")) > bodyLimit) {
    return failure("Choose a photo smaller than 2 MB.", 413);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const secret = process.env.WALL_RATE_LIMIT_SECRET;
  if (!url || !key || !secret) return failure("Sharing is temporarily unavailable. Try again soon.", 503);

  let form: FormData;
  try {
    form = await readForm(request);
  } catch (error) {
    if (error instanceof BodyTooLarge) return failure("Choose a photo smaller than 2 MB.", 413);
    return failure("The note couldn’t be read. Try sharing it again.", 400);
  }

  const rawMessage = form.get("message");
  const rawAlt = form.get("photoAlt");
  const id = form.get("id");
  const photo = form.get("photo");
  if (typeof rawMessage !== "string" || typeof id !== "string" || !uuid.test(id) ||
      (rawAlt !== null && typeof rawAlt !== "string") || typeof photo === "string") {
    return failure("The note couldn’t be read. Try sharing it again.", 400);
  }

  const message = rawMessage.trim();
  const photoAlt = rawAlt?.trim() || null;
  if (!message && !photo) return failure("Write a note or add a photo first.", 400);
  if (characterCount(rawMessage) > MESSAGE_LIMIT || message.includes("\0")) {
    return failure("Keep your note to 280 characters.", 400);
  }
  if (photoAlt && (!photo || characterCount(photoAlt) > ALT_LIMIT || photoAlt.includes("\0"))) {
    return failure("Keep the photo description to 120 characters.", 400);
  }
  if (photo && (!photo.size || photo.size > MAX_PHOTO_BYTES || !PHOTO_FORMATS.includes(photo.type))) {
    return failure("Choose a JPEG, PNG, or WebP photo up to 2 MB.", 400);
  }

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: existing, error: lookupError } = await client
    .from("posts").select(POST_FIELDS).eq("id", id).maybeSingle();
  if (lookupError) return failure("The wall couldn’t be reached. Try again.", 503);
  if (existing) {
    if (existing.message !== message || existing.photo_alt !== photoAlt || !!existing.photo_path !== !!photo) {
      return failure("This note was already shared. Edit it before sending again.", 409);
    }
    return Response.json({ post: existing });
  }

  // Vercel overwrites this forwarding header. A shared bucket covers requests without it.
  const address = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const hash = createHmac("sha256", secret).update(address).digest("hex");
  const reservation = await client.rpc("reserve_wall_post", { client_key: hash, with_photo: !!photo });
  if (reservation.error) return failure("The wall couldn’t be reached. Try again.", 503);
  if (!reservation.data) {
    return failure(photo ? "The wall can’t take more photos right now. Try again later or share text." :
      "The wall has received too many notes. Give it a few minutes and try again.", 429);
  }

  let photoPath: string | null = null;
  if (photo) {
    let normalized: Buffer | null;
    try {
      normalized = await normalizePhoto(photo);
    } catch {
      normalized = null;
    }
    if (!normalized) return failure("Choose a smaller, still JPEG, PNG, or WebP photo.", 400);

    photoPath = `posts/${randomUUID()}.webp`;
    const { error } = await client.storage.from(PHOTO_BUCKET)
      .upload(photoPath, normalized, { contentType: "image/webp", cacheControl: "3600" });
    if (error) return failure("The photo couldn’t be uploaded. Try again.", 502);
  }

  const { data: post, error: insertError } = await client
    .from("posts").insert({ id, message, photo_path: photoPath, photo_alt: photoAlt })
    .select(POST_FIELDS).single();

  if (!insertError) return Response.json({ post }, { status: 201 });

  // Recheck before cleanup in case the insert committed but its response was lost.
  const saved = await client.from("posts").select(POST_FIELDS).eq("id", id).maybeSingle();
  if (photoPath && !saved.error && saved.data?.photo_path !== photoPath) {
    const { error } = await client.storage.from(PHOTO_BUCKET).remove([photoPath]);
    if (error) console.error("Wall photo cleanup failed", error.name);
  }
  if (saved.data?.message === message && saved.data.photo_alt === photoAlt &&
      !!saved.data.photo_path === !!photo) {
    return Response.json({ post: saved.data });
  }
  if (saved.data) return failure("This note was already shared. Edit it before sending again.", 409);
  return failure("Your note couldn’t be saved. Try sharing it again.", 503);
}
