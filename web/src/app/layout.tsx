import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

// Inter as a variable font, so the in-between weight 510 renders exactly.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Revu",
  description: "Review code changes and edit with your own AI key",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head>
        {/* Pick the theme before first paint: saved choice, else the system setting */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("revu:theme")||(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark");document.documentElement.classList.toggle("dark",t==="dark");document.documentElement.style.colorScheme=t}catch(e){document.documentElement.classList.add("dark")}`,
          }}
        />
        {/* Monaco's styles, served by the Revu server from node_modules/monaco-editor */}
        <link rel="stylesheet" href="/vs/editor/editor.main.css" />
      </head>
      <body className="h-full overflow-hidden">{children}</body>
    </html>
  );
}
