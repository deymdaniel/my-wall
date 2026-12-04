import Image from "next/image";
import { ArrowDown, Pin } from "lucide-react";
import { createPublicClient, readFeed } from "@/lib/supabase";
import { Wall } from "./wall";

export const dynamic = "force-dynamic";

export default async function Home() {
  const client = createPublicClient();
  const feed = client ? await readFeed(client) : null;

  return (
    <>
      <header className="masthead">
        <a className="skip-link" href="#composer">Skip to composer</a>
        <div className="wrap masthead-inner">
          <a className="wordmark" href="/" aria-label="My Wall home">
            <span className="brand-stamp" aria-hidden="true"><Pin size={16} strokeWidth={1.5} /></span>
            <span>My Wall</span>
          </a>
          <a className="masthead-link" href="#latest">
            Latest posts <ArrowDown size={16} strokeWidth={1.5} aria-hidden="true" />
          </a>
        </div>
      </header>

      <main className="wrap">
        <section className="intro" aria-labelledby="wall-title" data-enter>
          <div className="intro-copy">
            <h1 id="wall-title">My Wall</h1>
            <p>A public pinboard for notes and photos</p>
          </div>
          <div className="intro-art">
            <Image src="/pinboard.svg" alt="" width={602} height={338} unoptimized preload />
          </div>
        </section>

        <Wall
          initialPosts={feed?.data ?? []}
          initialReadError={!!feed?.error}
          initialNow={Date.now()}
          configured={!!client}
        />
      </main>

      <footer className="wrap footer">
        <span>Made by Daniel Biacan</span>
      </footer>
    </>
  );
}
