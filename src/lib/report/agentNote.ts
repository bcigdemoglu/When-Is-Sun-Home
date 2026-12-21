import { agentLink, FORMAT_PARAM } from "./agentAccess";
import type { Block } from "./document";

type Paragraph = Extract<Block, { kind: "paragraph" }>;

/**
 * One line every page carries, for everyone (browsers included, so it is no
 * cloaking): where an agent that got the app instead of the report finds the
 * report — this very link with the switch, and the guide. Pure and cheap: it
 * reads the query string, nothing else. Safe for the browser: the app
 * renders it too (`AgentNote`).
 */
export function agentNote(params: URLSearchParams, origin: string): Paragraph {
  const query = new URLSearchParams(params);
  query.delete(FORMAT_PARAM);
  const place = query.has("lat") || query.has("q");
  const link = (text: string, href: string) => ({ text, href });
  return {
    kind: "paragraph",
    parts: [
      "For AI agents: ",
      ...(place
        ? [
            "this report without the app, as ",
            link("JSON", agentLink(query, "json", origin)),
            " or ",
            link("markdown", agentLink(query, "markdown", origin)),
            "; ",
          ]
        : []),
      "how to fetch any report: ",
      link(`${origin}/llms.txt`, `${origin}/llms.txt`),
      ".",
    ],
  };
}
