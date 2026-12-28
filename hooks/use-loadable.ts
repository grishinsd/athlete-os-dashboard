"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { messageOf } from "@/lib/errors";

export type Loadable<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      data: T;
      /** True while a reload is running; the last data stays on screen. */
      refreshing: boolean;
      /** Set when a reload failed; the last data stays on screen. */
      refreshError: string | null;
      /** When `data` arrived, as milliseconds since the epoch. */
      loadedAt: number;
    };

/**
 * Runs `loader` on mount and whenever `key` changes, and exposes `reload`.
 * A result that arrives after a newer request started is dropped.
 */
export function useLoadable<T>(loader: () => Promise<T>, key: string): { state: Loadable<T>; reload: () => void } {
  const [state, setState] = useState<Loadable<T>>({ status: "loading" });
  const loaderRef = useRef(loader);
  const requestRef = useRef(0);

  useEffect(() => {
    loaderRef.current = loader;
  });

  const run = useCallback(() => {
    const request = (requestRef.current += 1);
    setState((previous) =>
      previous.status === "ready" ? { ...previous, refreshing: true, refreshError: null } : { status: "loading" },
    );
    loaderRef.current().then(
      (data) => {
        if (request !== requestRef.current) {
          return;
        }
        setState({ status: "ready", data, refreshing: false, refreshError: null, loadedAt: Date.now() });
      },
      (error: unknown) => {
        if (request !== requestRef.current) {
          return;
        }
        const message = messageOf(error);
        setState((previous) =>
          previous.status === "ready"
            ? { ...previous, refreshing: false, refreshError: message }
            : { status: "error", message },
        );
      },
    );
  }, []);

  useEffect(() => {
    setState({ status: "loading" });
    // The loader ref is updated by the effect above, which runs first.
    run();
    return () => {
      requestRef.current += 1;
    };
  }, [key, run]);

  return { state, reload: run };
}
