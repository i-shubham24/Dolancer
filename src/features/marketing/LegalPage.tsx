import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { formatDate } from "@/lib/datetime";
import { cn } from "@/lib/cn";
import { Skeleton, LoadingAnnounce } from "@/components/brutal/Skeleton";
import { EmptyState, ErrorState } from "@/components/brutal/EmptyState";
import { CONTACT } from "./content";
import { LEGAL_PAGES, LOCAL_DOCUMENTS, isLegalKind, type LegalDocument, type LegalKind } from "./legal-documents";

async function fetchLegalDocument(kind: LegalKind): Promise<LegalDocument | null> {
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    return demoRespond(() => LOCAL_DOCUMENTS[kind]);
  }

  try {
    const doc = await api.get<LegalDocument>(`/public/legal/${encodeURIComponent(kind)}`, {
      skipAuth: true,
      skipRefresh: true,
    });
    return doc ?? LOCAL_DOCUMENTS[kind];
  } catch {
    return LOCAL_DOCUMENTS[kind];
  }
}

function LegalBody({ content }: { content: string }) {
  const blocks = content.split(/\n{2,}/).filter((block) => block.trim().length > 0);

  return (
    <div className="space-y-4">
      {blocks.map((block, index) => {
        const text = block.trim();
        const heading = /^#{1,3}\s+/.test(text);
        if (heading) {
          return (
            <h2 key={index} className="pt-4 text-xl font-extrabold tracking-[-0.03em] first:pt-0">
              {text.replace(/^#{1,3}\s+/, "")}
            </h2>
          );
        }
        const lines = text.split(/\n/);
        if (lines.every((line) => line.startsWith("- "))) {
          return (
            <ul key={index} className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-2 marker:text-ink-muted">
              {lines.map((line, lineIndex) => (
                <li key={lineIndex}>{line.slice(2)}</li>
              ))}
            </ul>
          );
        }
        return <p key={index} className="whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{text}</p>;
      })}
    </div>
  );
}

export function LegalPage() {
  const { kind } = useParams<{ kind: string }>();
  const resolved: LegalKind = isLegalKind(kind) ? kind : "terms";
  const document = useQuery({ queryKey: ["legal", resolved], queryFn: () => fetchLegalDocument(resolved) });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-16 lg:px-6 lg:py-20">
      <nav className="mb-8 flex flex-wrap gap-2" aria-label="Legal documents">
        {LEGAL_PAGES.map((option) => (
          <Link key={option.kind} to={`/legal/${option.kind}`} aria-current={option.kind === resolved ? "page" : undefined} className={cn("rounded-full border border-line-card px-4 py-2 text-sm font-extrabold transition-all duration-[120ms]", option.kind === resolved ? "bg-accent shadow-soft-sm" : "bg-surface hover:shadow-soft-sm")}>
            {option.label}
          </Link>
        ))}
      </nav>

      {document.isLoading ? (
        <div className="space-y-4"><LoadingAnnounce label="Loading the document" /><Skeleton className="h-10 w-2/3" /><Skeleton className="h-4 w-40" /><Skeleton className="h-64 w-full" /></div>
      ) : document.isError ? (
        <ErrorState description="This document did not load." onRetry={() => void document.refetch()} />
      ) : !document.data ? (
        <EmptyState title="Not published yet" description="This document is not available in the current environment. Contact us and we will send the current version." />
      ) : (
        <article>
          <header className="border-b border-line-card pb-6">
            <h1 className="text-4xl font-extrabold tracking-[-0.04em]">{document.data.title}</h1>
            <p className="mt-3 text-sm text-ink-muted">Version {document.data.version}{document.data.effectiveAt ? `, effective ${formatDate(document.data.effectiveAt)}` : ""}</p>
          </header>
          <div className="mt-8"><LegalBody content={document.data.content} /></div>
          <footer className="mt-12 border-t border-line-subtle pt-6 text-xs leading-relaxed text-ink-muted">
            <p>Dolancer is operated by {CONTACT.company}, {CONTACT.jurisdiction}. Questions about this document can go to <a href={`mailto:${CONTACT.email}`} className="underline underline-offset-2 hover:text-ink">{CONTACT.email}</a>.</p>
          </footer>
        </article>
      )}
    </div>
  );
}
