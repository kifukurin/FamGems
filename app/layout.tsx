import type { Metadata, Viewport } from "next";
import { appName } from "@/lib/app-name";
import { themeScript } from "@/lib/themes";
import "./globals.css";

export const metadata: Metadata = {
  title: appName,
  description: "Our family's photos and memories",
  appleWebApp: { capable: true, title: appName, statusBarStyle: "default" },
  // Keep the app out of search engines.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#fff4ec",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The script sets the chosen background colour on <html> before React
    // starts, hence suppressHydrationWarning (for that attribute only).
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full flex flex-col text-ink font-sans">
        {children}
      </body>
    </html>
  );
}
