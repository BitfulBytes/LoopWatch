import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { chooseColorMode, useColorMode } from "../color-mode.ts";

/** Shows the mode it switches to. */
export function ColorModeButton() {
  const other = useColorMode() === "dark" ? "light" : "dark";
  const label = `Switch to ${other} mode`;

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      onClick={() => chooseColorMode(other)}
    >
      {other === "dark" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
    </Button>
  );
}
