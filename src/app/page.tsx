import type { Metadata } from "next";
import { headers } from "next/headers";
import type { JSX } from "react";
import { App } from "@/components/app/App";
import { ReadingCopy } from "@/components/app/ReadingCopy";
import { AgentNote } from "@/components/app/AgentNote";
import { ReportBlocks } from "@/components/app/ReportBlocks";
import { FORMAT_PARAM } from "@/lib/report/agentAccess";
import { readingCopyFor, requestOrigin } from "@/lib/report/page";
import { isProblem, reportRequestFromParams } from "@/lib/report/request";
import {
  OG_SIZE,
  shareMetadataFromParams,
  toUrlSearchParams,
  type SearchParamsRecord,
} from "./og/model";

interface HomeProps {
  searchParams: Promise<SearchParamsRecord>;
}

/**
 * A link that pins a place (a shared link) gets its own title, description
 * and preview image — the answer, taken from the link itself. Nothing is
 * fetched or computed here beyond decoding the query string, and garbage in
 * it falls back to the site's default metadata (from the root layout).
 */
export async function generateMetadata({ searchParams }: HomeProps): Promise<Metadata> {
  try {
    const params = toUrlSearchParams(await searchParams);
    const share = shareMetadataFromParams(params);
    // The home page points agents to the guide.
    if (!share) return { alternates: { types: { "text/markdown": "/llms.txt" } } };
    const request = reportRequestFromParams(params);
    const query = isProblem(request) ? null : request.settings.toString();
    const images = [{ url: share.imagePath, ...OG_SIZE, alt: share.imageAlt, type: "image/png" }];
    return {
      title: { absolute: share.title },
      description: share.description,
      // One spot can be linked with endless parameter variations; none of
      // them should compete with the home page in search results. No
      // canonical: a place is not a copy of the home page.
      robots: { index: false, follow: true },
      alternates: {
        ...(query !== null && query !== ""
          ? {
              types: {
                "text/markdown": `/api/report.md?${query}`,
                "application/json": `/api/report?${query}`,
              },
            }
          : {}),
      },
      openGraph: {
        type: "website",
        siteName: "When Is Sun Home?",
        title: share.title,
        description: share.description,
        images,
      },
      twitter: {
        card: "summary_large_image",
        title: share.title,
        description: share.description,
        images,
      },
    };
  } catch {
    return {};
  }
}

/** Seconds: a reading copy waits for the report (its own deadline is 20 s). */
export const maxDuration = 30;

/**
 * The app, for everyone. A client that is not a browser opening the page
 * (an agent, a script) also gets the report itself as plain HTML, rendered
 * here — the same blocks as `/api/report.md` (see `lib/report/page.ts`).
 */
export default async function Home({ searchParams }: HomeProps): Promise<JSX.Element> {
  const params = toUrlSearchParams(await searchParams);
  const requestHeaders = await headers();
  const blocks = await readingCopyFor(params, requestHeaders);
  const noteQuery = new URLSearchParams(params);
  noteQuery.delete(FORMAT_PARAM);
  return (
    <>
      {blocks && (
        <ReadingCopy>
          <ReportBlocks blocks={blocks} />
        </ReadingCopy>
      )}
      <App />
      {/* Last, so a screen reader does not start with it. */}
      <AgentNote initialQuery={noteQuery.toString()} origin={requestOrigin(requestHeaders)} />
    </>
  );
}
