"use client";

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";

interface Toast {
  id: number;
  message: string;
  kind: "info" | "error" | "success";
}

const ToastContext = createContext<(message: string, kind?: Toast["kind"]) => void>(
  () => {},
);

export function useToast() {
  return useContext(ToastContext);
}

/**
 * Avisos temporários: aparecem uma vez, somem em segundos e têm X.
 * Sem histórico de erros acumulado na tela.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (message: string, kind: Toast["kind"] = "info") => {
      const id = ++idRef.current;
      setToasts((prev) => {
        if (prev.some((t) => t.message === message)) return prev;
        return [...prev.slice(-2), { id, message, kind }];
      });
      window.setTimeout(() => dismiss(id), 6000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="fixed bottom-20 inset-x-0 z-50 flex flex-col items-center gap-2 px-4 pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 max-w-md w-full rounded-xl border px-4 py-3 text-sm shadow-xl ${
              toast.kind === "error"
                ? "bg-red-950/95 border-red-500/50 text-red-100"
                : toast.kind === "success"
                  ? "bg-emerald-950/95 border-emerald-500/40 text-emerald-100"
                  : "bg-surface2/95 border-line text-ink"
            }`}
          >
            <p className="flex-1">{toast.message}</p>
            <button
              onClick={() => dismiss(toast.id)}
              aria-label="Fechar aviso"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full leading-none hover:bg-surface"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
