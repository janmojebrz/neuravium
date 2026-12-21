"use client";
import { useEffect, useState } from "react";
import type { Intelligence } from "@/lib/intelligence/types";

let request: Promise<Intelligence> | null = null;
export function useIntelligence(snapshot: string) {
  const [data, setData] = useState<Intelligence | null>(null), [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    request ??= fetch("/api/intelligence").then(async response => {
      if (!response.ok) throw new Error("Intelligence unavailable");
      return response.json() as Promise<Intelligence>;
    }).catch(error => { request = null; throw error; });
    request.then(value => {
      if (!active) return;
      if (value.snapshot !== snapshot) { request = null; setError("The dataset changed. Reload this page before comparing evidence."); return; }
      setData(value); setError("");
    }).catch(() => { if (active) setError("Research analysis could not be loaded. Retry to load the local evidence."); });
    return () => { active = false; };
  }, [snapshot, attempt]);
  return { data, error, retry: () => setAttempt(n => n + 1) };
}
