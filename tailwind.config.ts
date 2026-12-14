import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        graphite: {
          950: "#0b0d12",
          900: "#12151d",
          800: "#1a1f2b",
          700: "#262d3d",
          600: "#39435a",
        },
        royal: {
          blue: "#2f7bff",
          red: "#ff3b4e",
          purple: "#9b4dff",
        },
      },
      fontFamily: {
        sans: ["system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        serif: ["Georgia", "Times New Roman", "serif"],
      },
    },
  },
  plugins: [],
};
export default config;
