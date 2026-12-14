import type { Config } from "tailwindcss";

/**
 * Visual aprovado do espaço TheuzKingNovel:
 * fundo grafite #121218, superfícies #1b1b24/#232331, texto #eceaf4,
 * roxo primário #8b5cf6, azul de destaque #38bdf8, raio de 14px.
 * Os apelidos graphite/royal apontam para a mesma paleta para as telas
 * secundárias (termos, privacidade, login) acompanharem o tema.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        base: "#121218",
        surface: "#1b1b24",
        surface2: "#232331",
        ink: "#eceaf4",
        dim: "#a5a3b8",
        line: "#2e2e3f",
        primary: "#8b5cf6",
        accent: "#38bdf8",
        graphite: {
          950: "#121218",
          900: "#1b1b24",
          800: "#232331",
          700: "#2e2e3f",
          600: "#3d3d52",
        },
        royal: {
          blue: "#38bdf8",
          red: "#ef4444",
          purple: "#8b5cf6",
        },
      },
      borderRadius: {
        xl: "14px",
        "2xl": "16px",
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
