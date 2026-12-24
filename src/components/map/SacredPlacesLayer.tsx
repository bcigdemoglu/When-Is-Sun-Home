"use client";

import { useEffect, useRef, useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { Marker, useControl } from "react-map-gl/maplibre";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SACRED_PLACES } from "@/lib/sacredPlaces/places";
import type { SacredPlace } from "@/lib/sacredPlaces/types";
import {
  areaText,
  byState,
  NO_ADVICE_TEXT,
  SACRED_INTRO,
  SACRED_LABEL,
  SACRED_NOTE,
  sacredTitle,
  sacredToText,
  sourceText,
} from "@/lib/sacredPlaces/words";
import { useMapUi } from "./mapUi";
import { makePresentational } from "./marker";

/** Close enough to see where a place is, never closer than its region. */
const LOOK_ZOOM = 10;
const LINK =
  "font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink";

interface SacredPlacesLayerProps {
  /** Fixed for the life of the component: give it a new `key` to move it (as `TreeLegend`). */
  corner: "top-left" | "bottom-left";
  hasPin: boolean;
}

/**
 * The marks of the "Indigenous sacred places", a corner box that always says
 * what an empty map does not mean, and the list. The marks are not among the
 * Tab stops: the keyboard goes through the list. Nothing
 * here moves the pin, asks the network or says how far a place is from it.
 */
export function SacredPlacesLayer({ corner, hasPin }: SacredPlacesLayerProps): JSX.Element {
  /** What the dialog shows: the list, one place, or nothing (closed). */
  const [shown, setShown] = useState<"list" | SacredPlace | null>(null);
  /** The place last opened: where the list goes on from. */
  const [opened, setOpened] = useState<string | null>(null);
  const open = (place: SacredPlace) => {
    setOpened(place.id);
    setShown(place);
  };
  const away = useMapUi((state) => state.away);
  const seeAll = useRef<HTMLButtonElement>(null);
  const marks = useRef(new Map<string, HTMLElement>());
  const [container] = useState(() => {
    const element = document.createElement("div");
    element.className = "maplibregl-ctrl sacred-legend";
    return element;
  });
  useControl(
    () => ({
      onAdd: () => container,
      onRemove: () => {
        container.remove();
      },
    }),
    { position: corner },
  );
  // After the markers' own effects, which name every one "Map marker".
  useEffect(() => {
    marks.current.forEach(makePresentational);
  }, []);
  const { send, setSacredPlaces } = useMapUi.getState();

  return (
    <>
      {SACRED_PLACES.map((place) => (
        <Marker
          key={place.id}
          longitude={place.location.lng}
          latitude={place.location.lat}
          anchor="center"
          ref={(marker) => {
            if (marker) marks.current.set(place.id, marker.getElement());
          }}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label={sacredTitle(place)}
            title={sacredTitle(place)}
            className="sacred-mark"
            onClick={() => {
              open(place);
            }}
          />
        </Marker>
      ))}
      {createPortal(
        <div role="group" aria-label={SACRED_LABEL}>
          <p className="text-ink-2">{SACRED_NOTE}</p>
          <button
            type="button"
            ref={seeAll}
            className="sacred-legend-button"
            onClick={() => {
              setOpened(null);
              setShown("list");
            }}
          >
            See all {SACRED_PLACES.length} {SACRED_LABEL}
          </button>
          {away && hasPin && (
            <button
              type="button"
              className="sacred-legend-button"
              onClick={() => {
                // This button goes away with the press: the focus must not.
                seeAll.current?.focus();
                send({ type: "recenter" });
              }}
            >
              Back to the pin
            </button>
          )}
          {/* Without a pin there is no Viewpoint panel, where its switch is. */}
          {!hasPin && (
            <button
              type="button"
              className="sacred-legend-button"
              onClick={() => {
                setSacredPlaces(false);
              }}
            >
              Hide
            </button>
          )}
        </div>,
        container,
      )}
      {/* On the page itself: a press in it is never a press on the map. */}
      {createPortal(
        <Dialog
          open={shown !== null}
          title={shown === null || shown === "list" ? SACRED_LABEL : sacredTitle(shown)}
          onClose={() => {
            setShown(null);
          }}
        >
          {shown === "list" && <PlaceList opened={opened} onOpen={open} />}
          {shown !== null && shown !== "list" && (
            <PlaceDetail
              place={shown}
              onList={() => {
                setShown("list");
              }}
              onLook={() => {
                setShown(null);
                send({ type: "look", at: shown.location, zoom: LOOK_ZOOM });
              }}
            />
          )}
        </Dialog>,
        document.body,
      )}
    </>
  );
}

function PlaceList({
  opened,
  onOpen,
}: {
  opened: string | null;
  onOpen: (place: SacredPlace) => void;
}): JSX.Element {
  // Back from a place: go on from it, not from the top.
  const last = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    last.current?.focus();
  }, []);
  return (
    <div className="text-[15px]/[22px] text-ink-2">
      <p>{SACRED_INTRO}</p>
      <p className="mt-2 font-medium text-ink">{SACRED_NOTE}</p>
      {byState(SACRED_PLACES).map(({ state, places }) => (
        <section key={state} className="mt-4">
          <h3 className="type-card-title text-ink">{state}</h3>
          <ul>
            {places.map((place) => (
              <li key={place.id} className="border-t border-line first:border-t-0">
                <button
                  type="button"
                  ref={place.id === opened ? last : null}
                  className="min-h-11 w-full cursor-pointer py-2 text-left hover:text-ink"
                  onClick={() => {
                    onOpen(place);
                  }}
                >
                  <span className="block font-medium text-ink">{sacredTitle(place)}</span>
                  <span className="type-footnote block">{place.peoples.join("; ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function PlaceDetail({
  place,
  onList,
  onLook,
}: {
  place: SacredPlace;
  onList: () => void;
  onLook: () => void;
}): JSX.Element {
  const area = areaText(place);
  const { quotes, visiting } = place;
  return (
    <div className="space-y-3 text-[15px]/[22px] text-ink-2">
      <p className="text-ink">{sacredToText(place)}</p>
      {quotes.map((words) => (
        <figure key={words.text}>
          <blockquote className="border-l-2 border-line pl-3 text-ink">“{words.text}”</blockquote>
          <figcaption className="type-footnote mt-1">
            {sourceText(words)}:{" "}
            <a href={words.url} target="_blank" rel="noopener noreferrer" className={LINK}>
              {words.title}
            </a>
          </figcaption>
        </figure>
      ))}
      <p>
        <span className="font-medium text-ink">Visiting: </span>
        {visiting === null ? (
          NO_ADVICE_TEXT
        ) : (
          <>
            “{visiting.text}”{" "}
            <a href={visiting.url} target="_blank" rel="noopener noreferrer" className={LINK}>
              Source
            </a>
          </>
        )}
      </p>
      {area !== null && <p>{area}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="tonal" onClick={onLook}>
          Show on the map
        </Button>
        <Button variant="ghost" onClick={onList}>
          All places
        </Button>
      </div>
    </div>
  );
}
