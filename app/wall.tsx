"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowUpRight, ImagePlus, Pin, RotateCw, X } from "lucide-react";
import { createPublicClient, readFeed } from "@/lib/supabase";
import {
  ALT_LIMIT, characterCount, MAX_PHOTO_BYTES, MESSAGE_LIMIT, newestFirst,
  PHOTO_BUCKET, PHOTO_FORMATS, type Post,
} from "@/lib/wall";

type Connection = "connecting" | "live" | "retrying" | "offline";

const connectionLabel: Record<Connection, string> = {
  connecting: "Connecting",
  live: "Live updates",
  retrying: "Reconnecting",
  offline: "Feed unavailable",
};

const numberFormat = new Intl.RelativeTimeFormat("en", { numeric: "always" });
const dateFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function getTimeLabel(date: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(date)) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return numberFormat.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86400) return numberFormat.format(-Math.floor(seconds / 3600), "hour");
  if (seconds < 604800) return numberFormat.format(-Math.floor(seconds / 86400), "day");
  return dateFormat.format(new Date(date));
}

type WallProps = {
  initialPosts: Post[];
  initialReadError: boolean;
  initialNow: number;
  configured: boolean;
};

export function Wall({ initialPosts, initialReadError, initialNow, configured }: WallProps) {
  const [posts, setPosts] = useState(initialPosts);
  const [feedError, setFeedError] = useState(initialReadError);
  const [connection, setConnection] = useState<Connection>(configured ? "connecting" : "offline");
  const [now, setNow] = useState(initialNow);
  const [highlight, setHighlight] = useState<string | null>(null);
  const refreshFeed = useRef<() => void>(() => {});
  const eventVersion = useRef(0);

  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const timer = window.setInterval(updateTime, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const client = createPublicClient();
    if (!client) return;
    let active = true;
    let subscribed = false;
    let requestVersion = 0;

    const refresh = async () => {
      const request = ++requestVersion;
      const lastEvent = eventVersion.current;
      const { data, error } = await readFeed(client);
      if (!active || request !== requestVersion) return;

      setFeedError(!!error);
      if (data) setPosts((current) => lastEvent === eventVersion.current ? data : newestFirst([...data, ...current]));
    };
    refreshFeed.current = () => { void refresh(); };

    const channel = client.channel("wall-feed")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, ({ new: row }) => {
        if (!active) return;
        eventVersion.current++;
        setPosts((current) => newestFirst([row as Post, ...current]));
      })
      .subscribe((status) => {
        if (!active) return;
        subscribed = status === "SUBSCRIBED";
        setConnection(subscribed ? "live" : "retrying");
        if (subscribed) void refresh();
      });

    const refreshVisibleFeed = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const fallback = window.setInterval(() => {
      if (!subscribed) refreshVisibleFeed();
    }, 15_000);

    document.addEventListener("visibilitychange", refreshVisibleFeed);
    window.addEventListener("online", refreshVisibleFeed);

    return () => {
      active = false;
      window.clearInterval(fallback);
      document.removeEventListener("visibilitychange", refreshVisibleFeed);
      window.removeEventListener("online", refreshVisibleFeed);
      void client.removeChannel(channel);
    };
  }, []);

  function addPost(post: Post) {
    eventVersion.current++;
    setPosts((current) => newestFirst([post, ...current]));
    setHighlight(post.id);
    setNow(Date.now());
  }

  useEffect(() => {
    if (!highlight) return;
    const post = document.getElementById(`post-${highlight}`);
    if (!post) return;
    const bounds = post.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
      post.scrollIntoView({ block: bounds.height > window.innerHeight ? "start" : "nearest" });
    }
  }, [highlight]);

  return (
    <div className="wall-layout">
      <aside className="wall-guide" aria-labelledby="guide-title">
        <div className="guide-title">
          <Pin size={18} strokeWidth={1.65} aria-hidden="true" />
          <h2 id="guide-title">About this wall</h2>
        </div>
        <p>Anyone can post. Notes and photos are public, so only share what you’d pin up in a public place.</p>
        <div className="wall-status" role="status">
          <span className="indicator" data-connection={connection} aria-hidden="true" />
          {connectionLabel[connection]}
        </div>
      </aside>

      <div className="wall-content">
        <Composer configured={configured} onPost={addPost} />

        <section id="latest" className="feed" aria-labelledby="feed-heading">
          <header className="feed-header">
            <h2 id="feed-heading">Latest posts</h2>
            <span>Newest first</span>
          </header>
          {feedError && (
            <div className="feed-notice">
              <span>Couldn’t load the latest posts.</span>
              <button type="button" onClick={() => refreshFeed.current()}>
                <RotateCw size={16} strokeWidth={1.6} /> Try again
              </button>
            </div>
          )}
          {posts.length ? (
            <ol className="posts">
              {posts.map((post) => <PostCard key={post.id} post={post} now={now} recent={highlight === post.id} />)}
            </ol>
          ) : !feedError && (
            <p className="feed-notice">{configured ? "The wall is empty. Leave the first note." : "The wall is temporarily unavailable."}</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Composer({ configured, onPost }: { configured: boolean; onPost: (post: Post) => void }) {
  const [message, setMessage] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoAlt, setPhotoAlt] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [busy, setBusy] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const requestId = useRef<string | null>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const photoButton = useRef<HTMLButtonElement>(null);
  const count = characterCount(message);
  const canShare = configured && !busy && count <= MESSAGE_LIMIT &&
    characterCount(photoAlt) <= ALT_LIMIT && (!!message.trim() || !!photo);

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function markEdited() {
    requestId.current = null;
    setError("");
    setAnnouncement("");
  }

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!PHOTO_FORMATS.includes(file.type) || !file.size || file.size > MAX_PHOTO_BYTES) {
      setError("Choose a JPEG, PNG, or WebP photo up to 2 MB.");
      return;
    }
    markEdited();
    setPreview(null);
    setPhotoAlt("");
    setPhoto(file);
    setAnnouncement("Photo attached.");
  }

  function removePhoto() {
    markEdited();
    setPhoto(null);
    setPhotoAlt("");
    setPreview(null);
    photoButton.current?.focus();
    setAnnouncement("Photo removed.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canShare) return;
    requestId.current ??= crypto.randomUUID();
    setBusy(true);
    setError("");
    setAnnouncement("");

    const form = new FormData();
    form.set("id", requestId.current);
    form.set("message", message);
    if (photo) {
      form.set("photo", photo);
      form.set("photoAlt", photoAlt);
    }

    try {
      const response = await fetch("/api/posts", { method: "POST", body: form });
      const result: { post?: Post; error?: string } = await response.json();
      if (!response.ok || !result.post) {
        setError(result.error ?? "Your note couldn’t be shared. Try again.");
        return;
      }
      onPost(result.post);
      requestId.current = null;
      setMessage("");
      setPhoto(null);
      setPhotoAlt("");
      setPreview(null);
      setAnnouncement("Your post is on the wall.");
    } catch {
      setError("Your note couldn’t be shared. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="composer" className="composer" aria-labelledby="composer-heading">
      <h2 id="composer-heading"><label htmlFor="wall-message">Leave a note</label></h2>
      <form onSubmit={submit} aria-busy={busy}>
        <textarea
          id="wall-message"
          placeholder="What’s on your mind?"
          value={message}
          readOnly={busy}
          aria-describedby={count > MESSAGE_LIMIT ? "message-over-limit" : "character-limit"}
          aria-invalid={count > MESSAGE_LIMIT}
          onFocus={() => setInputFocused(true)}
          onBlur={() => setInputFocused(false)}
          onChange={(event) => {
            markEdited();
            setMessage(event.target.value);
          }}
        />
        <span id="character-limit" className="sr-only">Up to 280 characters. Your note will be public.</span>
        {count > MESSAGE_LIMIT && <p id="message-over-limit" className="form-error" role="alert">Keep your note to 280 characters.</p>}

        {photo && (
          <div className="attachment">
            {/* Local object URLs and public Storage URLs already point at bounded images. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview && <img className="attachment-thumb" src={preview} alt="" width="64" height="64" />}
            <div className="attachment-fields">
              <span className="file-name">{photo.name}</span>
              <label className="sr-only" htmlFor="photo-description">Photo description (optional)</label>
              <input
                id="photo-description"
                type="text"
                maxLength={ALT_LIMIT}
                placeholder="Photo description (optional)"
                value={photoAlt}
                readOnly={busy}
                onChange={(event) => {
                  markEdited();
                  setPhotoAlt(event.target.value);
                }}
              />
            </div>
            <button type="button" className="remove-photo" aria-label="Remove photo" disabled={busy} onClick={removePhoto}>
              <X size={18} strokeWidth={1.65} />
            </button>
          </div>
        )}

        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="composer-actions">
          <button
            className="photo-button"
            type="button"
            ref={photoButton}
            disabled={busy || !configured}
            onClick={() => filePicker.current?.click()}
          >
            <ImagePlus size={18} strokeWidth={1.65} aria-hidden="true" />
            {photo ? "Change photo" : "Add photo"}
          </button>
          <input ref={filePicker} type="file" accept={PHOTO_FORMATS.join(",")} onChange={selectPhoto} hidden />
          <div className="share-actions">
            <span className="char-count" data-over={count > MESSAGE_LIMIT} data-active={inputFocused} aria-hidden="true">
              {count}<span className="counter-divider">/</span>{MESSAGE_LIMIT}
            </span>
            <button className="share-button" type="submit" disabled={!canShare}>
              {busy ? "Sharing…" : "Share"}
              <ArrowUpRight size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="sr-only" role="status">{announcement}</div>
      </form>
    </section>
  );
}

function PostCard({ post, now, recent }: { post: Post; now: number; recent: boolean }) {
  const keeper = post.author_name === "Wall keeper";
  return (
    <li id={`post-${post.id}`} className="post" data-recent={recent}>
      <article aria-label={`Post by ${post.author_name}`}>
        <div className="post-head">
          <span className="post-avatar" data-keeper={keeper} aria-hidden="true">
            <Pin size={18} strokeWidth={1.65} />
          </span>
          <h3>{post.author_name}</h3>
          <time dateTime={post.created_at}>{getTimeLabel(post.created_at, now)}</time>
        </div>
        {post.message && <p className="post-message" dir="auto">{post.message}</p>}
        {post.photo_path && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            className="post-photo"
            src={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${PHOTO_BUCKET}/${post.photo_path}`}
            alt={post.photo_alt ?? `Photo shared by ${post.author_name}`}
            loading="lazy"
            decoding="async"
          />
        )}
      </article>
    </li>
  );
}
