import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const SITE = "https://still-true.vercel.app";
const DESCRIPTION =
  "A standing sanity check on the external facts your project depends on. Declare your stack; Still True re-verifies what you are relying on against live documentation and tells you when one stops being true.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: {
    default: "Still True — is what you believe about your stack still true?",
    template: "%s · Still True",
  },
  description: DESCRIPTION,
  keywords: [
    "documentation monitoring",
    "breaking changes",
    "rate limits",
    "dependency drift",
    "RAG",
    "verification",
  ],
  authors: [{ name: "Shubhayu Bhowmick", url: "https://github.com/Shubhayu-Bhowmick" }],
  openGraph: {
    type: "website",
    url: SITE,
    siteName: "Still True",
    title: "Still True",
    description: DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: "Still True", description: DESCRIPTION },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
