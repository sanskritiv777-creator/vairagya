import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getThemePref, resolveTheme, setThemePref, type ThemePref, watchSystemTheme } from "@/lib/theme";

type ResolvedTheme = "dark" | "light";

export function ThemeToggle({
  className,
  onThemeChange,
}: {
  className?: string;
  onThemeChange?: (theme: ResolvedTheme) => void;
}) {
  const [preference, setPreference] = useState<ThemePref>(() => getThemePref());
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => resolveTheme(getThemePref()));
  const activeTheme = preference === "system" ? systemTheme : preference;

  useEffect(() => {
    const syncPreference = () => {
      const currentPreference = getThemePref();
      setPreference(currentPreference);
      setSystemTheme(resolveTheme(currentPreference));
    };
    window.addEventListener("vairagya:theme-change", syncPreference);
    const stopWatchingSystemTheme = watchSystemTheme(() => setSystemTheme(resolveTheme("system")));
    return () => {
      window.removeEventListener("vairagya:theme-change", syncPreference);
      stopWatchingSystemTheme();
    };
  }, []);

  const chooseTheme = (next: ResolvedTheme) => {
    setThemePref(next);
    setPreference(next);
    onThemeChange?.(next);
  };

  return (
    <div
      className={cn("inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-border bg-card p-1", className)}
      role="group"
      aria-label="Color theme"
    >
      <Button
        type="button"
        size="sm"
        variant={activeTheme === "dark" ? "secondary" : "ghost"}
        aria-label="Dark mode"
        aria-pressed={activeTheme === "dark"}
        onClick={() => chooseTheme("dark")}
        className="h-8 gap-1.5 px-2 text-[11px]"
      >
        <Moon aria-hidden="true" />
        Dark
      </Button>
      <Button
        type="button"
        size="sm"
        variant={activeTheme === "light" ? "secondary" : "ghost"}
        aria-label="Light mode"
        aria-pressed={activeTheme === "light"}
        onClick={() => chooseTheme("light")}
        className="h-8 gap-1.5 px-2 text-[11px]"
      >
        <Sun aria-hidden="true" />
        Light
      </Button>
    </div>
  );
}