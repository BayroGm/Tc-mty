"use client";

import { useTransition } from "react";
import { Loader2, Repeat } from "lucide-react";
import { switchUser } from "@/lib/actions";
import { btn } from "@/components/ui";

export function SwitchToButton({ handle, label }: { handle: string; label: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => startTransition(() => switchUser(handle, true))} className={btn.primary}>
      {pending ? <Loader2 className="size-4 animate-spin" /> : <Repeat className="size-4" />}
      {label}
    </button>
  );
}
