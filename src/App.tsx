import { useLayoutEffect } from "react";
import { RouterProvider } from "react-router-dom";
import { AppProviders } from "@/providers/AppProviders";
import { router } from "@/routes";
import { env } from "@/lib/env";
import { PALETTE_META, useUiStore } from "@/stores/useUiStore";
import { ScrollProgress } from "@/components/common/ScrollEnhancements";
import { SplashLoader } from "@/components/ui/SplashLoader";

export default function App() {
  const palette = useUiStore((state) => state.palette);

  useLayoutEffect(() => {
    document.documentElement.dataset.palette = palette;
    // Keep the mobile browser chrome in the same theme colour.
    const meta = document.querySelector('meta[name="theme-color"]');
    const primary = PALETTE_META[palette]?.swatches[0];
    if (meta && primary) meta.setAttribute("content", primary);
  }, [palette]);

  if (env.configError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-6 text-center">
        <div className="max-w-md rounded-2xl border border-danger-ink/20 bg-surface p-6 shadow-sm space-y-2">
          <h1 className="text-lg font-extrabold text-ink">Configuration required</h1>
          <p className="text-sm text-ink-2">{env.configError}</p>
        </div>
      </div>
    );
  }

  return (
    <AppProviders>
      <SplashLoader />
      <ScrollProgress />
      <RouterProvider router={router} />
    </AppProviders>
  );
}
