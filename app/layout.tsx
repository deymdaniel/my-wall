import type { Metadata, Viewport } from "next";
import "@fontsource-variable/newsreader/wght.css";
import "@fontsource-variable/figtree";
import "./wall.css";

export const metadata: Metadata = {
  title: "My Wall",
  description: "A public pinboard for notes and photos. Anyone can share without an account.",
  openGraph: {
    title: "My Wall",
    description: "A public pinboard for notes and photos.",
    type: "website",
  },
  other: { "page-type": "software", "site-kind": "software" },
};

export const viewport: Viewport = { themeColor: "#f6f3eb" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-type="software">
      <body>{children}</body>
    </html>
  );
}
