export const FEED_SIZE = 50;
export const MESSAGE_LIMIT = 280;
export const ALT_LIMIT = 120;
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const STORED_PHOTO_BYTES = 600 * 1024;
export const PHOTO_BUCKET = "wall-photos";
export const PHOTO_FORMATS = ["image/jpeg", "image/png", "image/webp"];
export const POST_FIELDS = "id,author_name,message,photo_path,photo_alt,created_at";

export type Post = {
  id: string;
  author_name: string;
  message: string;
  photo_path: string | null;
  photo_alt: string | null;
  created_at: string;
};

export const characterCount = (value: string) => Array.from(value).length;

function subsecondDigits(timestamp: string) {
  return Number((timestamp.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0"));
}

export function newestFirst(posts: Post[]) {
  return Array.from(new Map(posts.map((post) => [post.id, post])).values())
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) ||
      subsecondDigits(b.created_at) - subsecondDigits(a.created_at) || b.id.localeCompare(a.id))
    .slice(0, FEED_SIZE);
}
