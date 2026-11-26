"use client";

import { useEffect, useRef, useState } from "react";

export function useUnsavedChangesGuard(initialValue: string, enabled = true) {
  const [value, setValue] = useState(initialValue);
  const [dirty, setDirty] = useState(false);
  const initialRef = useRef(initialValue);

  const onChange = (next: string) => {
    setValue(next);
    setDirty(next !== initialRef.current);
  };

  const reset = () => {
    setValue(initialRef.current);
    setDirty(false);
  };

  const markSaved = () => {
    initialRef.current = value;
    setDirty(false);
  };

  useEffect(() => {
    if (!enabled || !dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [enabled, dirty]);

  return { value, dirty, onChange, reset, markSaved };
}
