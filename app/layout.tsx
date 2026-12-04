import type { Metadata, Viewport } from "next";
import "@fontsource-variable/newsreader/wght.css";
import "@fontsource-variable/figtree";
import "./wall.css";

export const metadata: Metadata = {
  title: "My Wall",
  description: "A public pinboard for whatever’s on your mind. Leave a note, share a photo, or see what’s new.",
  openGraph: {
    title: "My Wall",
    description: "A public pinboard for whatever’s on your mind.",
    type: "website",
  },
  other: { "page-type": "software", "site-kind": "software" },
};

export const viewport: Viewport = { themeColor: "#f4f0e6" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-type="software">
      <body>{children}</body>
    </html>
  );
}
