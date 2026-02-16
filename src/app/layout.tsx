import type { Metadata } from "next";
import "./globals.css";
import { ConvexProvider } from "./ConvexProvider";

export const metadata: Metadata = {
  title: "Catan Cards",
  description: "Multiplayer Catan resource & development card tracker",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@400;700;900&family=Crimson+Pro:wght@400;500;600&display=swap" rel="stylesheet" />
      </head>
      <body>
        <ConvexProvider>{children}</ConvexProvider>
      </body>
    </html>
  );
}
