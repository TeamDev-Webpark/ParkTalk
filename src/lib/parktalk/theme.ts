import { createContext, useContext } from "react";

export type AppTheme = "dark" | "light";

export const AppThemeContext = createContext<{ theme: AppTheme; toggleTheme: () => void }>({
  theme: "dark",
  toggleTheme: () => {},
});

export function useAppTheme() {
  return useContext(AppThemeContext);
}
