import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Say what you feel like eating. Genie finds it, checks your diet and allergies, and orders when you say yes.",
};
export const viewport: Viewport = { themeColor: "#17683f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
