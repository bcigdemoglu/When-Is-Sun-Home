"use client";

import type { JSX } from "react";
import { useReportQuery } from "@/components/report/useReportQuery";
import { agentNote } from "@/lib/report/agentNote";
import { Parts } from "./ReportBlocks";

interface AgentNoteProps {
  /** The page's own query, as the server read it. */
  initialQuery: string;
  /** Where the links point: the origin the page was asked for. */
  origin: string;
}

/**
 * Out of sight, for everyone: where an agent that got the app finds the
 * report. The server renders it from the page's link; once the app runs it
 * follows the place on screen.
 */
export function AgentNote({ initialQuery, origin }: AgentNoteProps): JSX.Element {
  const query = useReportQuery(initialQuery);
  return (
    <div className="sr-only" data-agent-note="">
      <p>
        {/* Out of sight, so out of the keyboard's way too. */}
        <Parts parts={agentNote(new URLSearchParams(query), origin).parts} tabIndex={-1} />
      </p>
    </div>
  );
}
