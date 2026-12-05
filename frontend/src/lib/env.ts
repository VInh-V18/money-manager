/** Dia chi backend: VITE_API_URL / VITE_BACKEND_URL luc build; de trong -> cung ten mien voi trang (/api qua proxy). */

// Goc cua moi request REST (axios)
export const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.MODE === "development" ? "http://localhost:5001/api" : "/api");

// Goc cho Socket.IO ("" = cung ten mien)
export const BACKEND_URL =
  import.meta.env.VITE_BACKEND_URL ||
  (import.meta.env.MODE === "development" ? "http://localhost:5001" : "");

