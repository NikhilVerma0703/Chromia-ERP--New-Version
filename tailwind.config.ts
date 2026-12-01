import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // `brand` keeps DEFAULT/dark/light exactly as they were — every existing
        // `bg-brand`, `text-brand`, `bg-brand-dark` is untouched. The numeric
        // ramp is added for the Chromia module, which was written against a
        // 50-900 scale: the shades are Pacific teal, not the module's original
        // blue, so its screens read as part of this ERP rather than as a guest.
        brand: {
          DEFAULT: "#0f4c5c",
          dark: "#0a3540",
          light: "#5f8c97",
          50: "#eef5f7",
          100: "#d7e8ec",
          200: "#b0d1d9",
          300: "#7fb3bf",
          400: "#4b8fa0",
          500: "#1f6d80",
          600: "#0f4c5c",
          700: "#0d4150",
          800: "#0a3540",
          900: "#07262e",
        },
        pacific: {
          dark: "#112732",
          mid: "#9AA8B6",
          light: "#DAE1E8",
        },
        // Chromia's reserved status palette — one colour per slab outcome, never
        // reused for decoration. `active` is the brand teal so "in progress"
        // matches the rest of the ERP; the other five keep their meanings.
        status: {
          pending: "#94a3b8",
          active: "#1f6d80",
          done: "#16a34a",
          hold: "#d97706",
          recalibration: "#9333ea",
          waste: "#dc2626",
          // The rest of the six production places (27 Oct 2026) — the values
          // of lib/chromia/constants/production-places.ts.
          stock: "#327dff",
          approved: "#0891b2",
          processing: "#64748b",
          // Graded C → Trimming (7 Nov 2026).
          trimming: "#db2777",
          // Rejected from Received from Recalibration (1 Dec 2026).
          rejected: "#7c2d12",
        },
      },
      borderRadius: {
        card: "0.625rem",
      },
    },
  },
  plugins: [],
};

export default config;
