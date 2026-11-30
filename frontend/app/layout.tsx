import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ReportPilot | Donor reporting workspace",
  description: "A human-reviewed reporting workspace for international NGO teams."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
