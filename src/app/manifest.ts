import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return { name: "Prudent Monitoring", short_name: "Prudent", start_url: "/", display: "standalone", background_color: "#f4f6f7", theme_color: "#0e2859",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }, ...[192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png" }))] };
}
