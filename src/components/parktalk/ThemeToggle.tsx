import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppTheme } from "@/lib/parktalk/theme";

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useAppTheme();
  const light = theme === "light";

  return (
    <Button type="button" variant="ghost" size="icon" className={className} aria-label="ธีมสว่าง" aria-pressed={light} title={light ? "สลับเป็นธีมมืด" : "สลับเป็นธีมสว่าง"} onClick={toggleTheme}>
      {light ? <Sun className="h-5 w-5" aria-hidden="true" /> : <Moon className="h-5 w-5" aria-hidden="true" />}
    </Button>
  );
}
