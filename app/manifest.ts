import type { MetadataRoute } from "next";
import { appName } from "@/lib/app-name";

// Home-screen settings: name, icon, colours, and "open like an app".
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: appName,
    short_name: appName,
    description: "Our family's photos and memories",
    start_url: "/",
    display: "standalone",
    background_color: "#f6efe6",
    theme_color: "#f6efe6",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
