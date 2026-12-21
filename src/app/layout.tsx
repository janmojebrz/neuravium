import type { Metadata } from "next";
import "./globals.css";
import "@/components/interface/product.css";
import "@/components/interface/workbench.css";

export const metadata: Metadata = {
  applicationName: "Neuravium",
  robots: { index:false, follow:false },
  title: "Neuravium | Research connectome",
  description:
    "Explore Vanderbilt research through a luminous interactive connectome of real researchers and observed coauthorship. Independent, bounded public research dataset with explicit coverage limitations.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
