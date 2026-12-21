/**
 * The report as plain, semantic HTML — the reading copy the server renders
 * for clients that do not run the app (agents, scripts, text-only readers).
 * The same blocks as the markdown (`lib/report/document.ts`); no state, no
 * effects, so it renders on the server as it is.
 */
import type { JSX } from "react";
import type { Block, Inline } from "@/lib/report/document";

/** The HTML heading for each level a block can have. */
const HEADING_TAG = { 1: "h1", 2: "h2", 3: "h3" } as const;

/**
 * A run of text and links. `tabIndex={-1}` keeps the links out of the
 * keyboard's way where they are out of sight (they stay in the page's text).
 */
export function Parts({ parts, tabIndex }: { parts: Inline[]; tabIndex?: number }): JSX.Element {
  return (
    <>
      {parts.map((part, i) =>
        typeof part === "string" ? (
          <span key={i}>{part}</span>
        ) : (
          <a key={i} href={part.href} tabIndex={tabIndex}>
            {part.text}
          </a>
        ),
      )}
    </>
  );
}

export function ReportBlocks({ blocks }: { blocks: Block[] }): JSX.Element {
  return (
    <>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case "heading": {
            const Tag = HEADING_TAG[block.level];
            return <Tag key={i}>{block.text}</Tag>;
          }
          case "paragraph":
            return (
              <p key={i}>
                <Parts parts={block.parts} />
              </p>
            );
          case "quote":
            return (
              <blockquote key={i}>
                <p>{block.text}</p>
              </blockquote>
            );
          case "list":
            return (
              <ul key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Parts parts={item} />
                  </li>
                ))}
              </ul>
            );
          case "facts":
            return (
              <dl key={i}>
                {block.rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <Parts parts={value} />
                    </dd>
                  </div>
                ))}
              </dl>
            );
          case "table":
            return (
              <table key={i}>
                <thead>
                  <tr>
                    {block.head.map((cell) => (
                      <th key={cell} scope="col">
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, j) => (
                    <tr key={j}>
                      {row.map((cell, k) =>
                        k === 0 ? (
                          <th key={k} scope="row">
                            {cell}
                          </th>
                        ) : (
                          <td key={k}>{cell}</td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
        }
      })}
    </>
  );
}
