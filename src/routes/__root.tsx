import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { App } from "@capacitor/app";
import { isNative } from "@/native/platform";
import { completeOAuthCallback } from "@/native/oauth";
import { applyTheme, getThemePref, watchSystemTheme } from "@/lib/theme";

import appCss from "../styles.css?url";
import appIcon from "../assets/app-icon.png.asset.json";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "VAIRAGYA" },
      { name: "description", content: "VAIRAGYA is a modern personal finance app designed to help you track spending, manage income, monitor financial health, and make smarter money decisions." },
      { property: "og:title", content: "VAIRAGYA" },
      { property: "og:description", content: "VAIRAGYA is a modern personal finance app designed to help you track spending, manage income, monitor financial health, and make smarter money decisions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "VAIRAGYA" },
      { name: "twitter:description", content: "VAIRAGYA is a modern personal finance app designed to help you track spending, manage income, monitor financial health, and make smarter money decisions." },
      { property: "og:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/y0ypBTH6GNbfRHGLhSX6vNsERLk2/social-images/social-1782363241844-1000156053.webp" },
      { name: "twitter:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/y0ypBTH6GNbfRHGLhSX6vNsERLk2/social-images/social-1782363241844-1000156053.webp" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "apple-touch-icon", type: "image/png", sizes: "512x512", href: appIcon.url },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Manrope:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  // Apply the saved theme preference (dark / light / system) on every screen.
  useEffect(() => {
    applyTheme(getThemePref());
    return watchSystemTheme(() => applyTheme(getThemePref()));
  }, []);

    useEffect(() => {
    if (!isNative()) return;

    let disposed = false;
    let listener: { remove: () => Promise<void> } | undefined;

    const handleOAuthUrl = async (url: string) => {
      if (!url.startsWith("app.vairagya://")) {
        return;
      }
      // Account Aggregator consent return: just go back to the dashboard.
      if (url.startsWith("app.vairagya://aa/")) {
        if (!disposed) await router.navigate({ to: "/app", replace: true });
        return;
      }

      try {
        await completeOAuthCallback(url);

        if (disposed) return;

        await router.navigate({
          to: "/app",
          replace: true,
        });
      } catch (error) {
        console.error(
          "[Vairagya OAuth] callback failed:",
          error,
        );

        if (!disposed) {
          await router.navigate({
            to: "/auth",
            replace: true,
          });
        }
      }
    };

    void App.addListener("appUrlOpen", (event) => {
      void handleOAuthUrl(event.url);
    }).then((handle) => {
      listener = handle;

      if (disposed) {
        void handle.remove();
      }
    });

    void App.getLaunchUrl().then((result) => {
      if (result?.url) {
        void handleOAuthUrl(result.url);
      }
    });

    return () => {
      disposed = true;

      if (listener) {
        void listener.remove();
      }
    };
  }, [router]);
  
  useEffect(() => {
    let cancelled = false;
    import("@/integrations/supabase/client").then(({ supabase }) => {
      if (cancelled) return;
      const { data: sub } = supabase.auth.onAuthStateChange((event) => {
        if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
        router.invalidate();
        if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
      });
      // store unsubscribe on closure
      (RootComponent as unknown as { _sub?: { unsubscribe: () => void } })._sub = sub.subscription;
    });
    return () => {
      cancelled = true;
      const s = (RootComponent as unknown as { _sub?: { unsubscribe: () => void } })._sub;
      s?.unsubscribe();
    };
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
    </QueryClientProvider>
  );
}
