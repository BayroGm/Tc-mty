"use client";

import { useEffect, useRef } from "react";
import { markNotificationsRead } from "@/lib/actions";

export function MarkReadOnView() {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const timer = setTimeout(() => markNotificationsRead(), 1500);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
