import type { Metadata, Viewport } from "next";
import { appName } from "@/lib/app-name";
import "./globals.css";

export const metadata: Metadata = {
  title: appName,
  description: "Our family's photos and memories",
  appleWebApp: { capable: true, title: appName, statusBarStyle: "default" },
  // Keep the app out of search engines.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#f6efe6",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#f6efe6] text-stone-800 font-sans">
        {children}
      </body>
    </html>
  );
}
