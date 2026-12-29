import { Inter, Manrope, Hind_Siliguri } from "next/font/google";
import "./globals.css";
import { Toaster } from "react-hot-toast";
import { PermissionProvider } from "@/context/PermissionProvider";
import DemoBootstrap from "@/lib/DemoBootstrap";
import SWRPersist from "@/lib/SWRPersist";
import PwaRegister from "@/components/pwa/PwaRegister";
import InstallBanner from "@/components/pwa/InstallBanner";
import { handleDemoApi, isDemoMode } from "@/lib/demoApi";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
});

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const hindSiliguri = Hind_Siliguri({
  variable: "--font-hind-siliguri",
  subsets: ["bengali", "latin"],
  weight: ["300", "400", "500", "600", "700"],
});

export async function generateMetadata() {
  let faviconUrl = "/glowbeauty-favicon.png";
  try {
    if (isDemoMode()) {
      const data = await handleDemoApi("/api/store-settings");
      if (data?.data?.favicon) {
        faviconUrl = data.data.favicon;
      }
    } else {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
      const res = await fetch(`${apiUrl}/api/store-settings`, { next: { revalidate: 30 } });
      if (res.ok) {
        const data = await res.json();
        if (data?.data?.favicon) {
          faviconUrl = data.data.favicon;
        }
      }
    }
  } catch (e) {
    // fallback to /glowbeauty-favicon.png
  }

  return {
    title: "Glow Korean Beauty Admin Portal",
    description: "Glow Korean Beauty Ecommerce Management & Admin Dashboard",
    icons: {
      icon: faviconUrl,
      shortcut: faviconUrl,
      apple: faviconUrl,
    },
    // installed as an app (PWA) on iPhone / Android
    appleWebApp: { capable: true, statusBarStyle: "default", title: "Admin" },
  };
}

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* the saved theme is set before the page paints, so dark mode never flashes white */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("glow-admin-theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`,
          }}
        />
      </head>
      <body
        className={`${inter.variable} ${manrope.variable} ${hindSiliguri.variable} antialiased font-sans`}
      >
        <PermissionProvider>
          <DemoBootstrap />
          <SWRPersist />
          <PwaRegister />
          <InstallBanner appName="the Admin app" />
          {children}
          <Toaster
            toastOptions={{
              style: {
                background: "#102D50",
                color: "#FFFFFF",
                borderRadius: "10px",
              },
            }}
          />
        </PermissionProvider>
      </body>
    </html>
  );
}
