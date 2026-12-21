import type { MetadataRoute } from "next";

// Private research prototype. This is crawler guidance, not access control.
export default function robots(): MetadataRoute.Robots {
  return {rules:{userAgent:"*",disallow:"/"}};
}
