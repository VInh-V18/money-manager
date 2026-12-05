/**
 * Noi app dien thoai (Capacitor) voi React Router. Khong hien gi, gan 1 lan trong App.tsx.
 * Tren trinh duyet initNativeBridge khong lam gi.
 */

import { useEffect } from "react";
import { useNavigate } from "react-router";
import { initNativeBridge } from "@/lib/native";

/** Chi lam viec trong app dien thoai: deep link (widget, phim tat) + nut Back */
export function NativeBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    // initNativeBridge la ham async: component bi go truoc khi khoi tao xong thi go listener ngay khi co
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
