import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GUIDE_STEPS } from "@/lib/guide";

/** Guia completo em 8 passos (página /guia e Ajustes). */
export function GuideSteps() {
  return (
    <ol className="space-y-3">
      {GUIDE_STEPS.map((step) => (
        <li key={step.title} className="panel p-4 sm:p-5">
          <h3 className="section-title">{step.title}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-dim">{step.body}</p>
          <Link
            href={step.href}
            className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
          >
            {step.cta}
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        </li>
      ))}
    </ol>
  );
}
