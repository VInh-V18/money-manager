import { useEffect } from "react";
import { useNavigate } from "react-router";
import { initNativeBridge } from "@/lib/native";

/** Chi lam viec trong app dien thoai: deep link (widget, phim tat) + nut Back */
export function NativeBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void initNativeBridge((path) => navigate(path)).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [navigate]);
  return null;
}
