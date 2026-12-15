import "./globals.css";
export const metadata = { title: "Agent Console · Alchemyst", description: "Inspect streamed responses, tools and context." };
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
