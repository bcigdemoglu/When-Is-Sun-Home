// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { PinLinks } from "./OutLinks";
import { PropertyCard } from "./PropertyCard";
import { FakeIntersectionObserver } from "./testing";

const FIXTURES = path.join(__dirname, "..", "..", "..", "tests", "e2e", "fixtures", "property");
const fixture = (name: string) => fs.readFileSync(path.join(FIXTURES, `${name}.json`), "utf8");

/** The city's answers at the test house, by service. */
function answerFor(url: string): string {
  const { pathname, searchParams } = new URL(url);
  if (searchParams.get("returnCountOnly") === "true") return fixture("other-houses");
  const table: [RegExp, string][] = [
    [/Taxlots\/MapServer\/0\//, "taxlot"],
    [/COP_OpenData_Property\/MapServer\/184\//, "buildings"],
    [/BDS_Permit\/MapServer\/22\//, "permits"],
    [/ZoningCode\/MapServer\/16\//, "zoning"],
    [/PublicSafetyHazards\/MapServer\/116\//, "flood"],
    [/PublicSafetyHazards\/MapServer\/1422\//, "landslide"],
    [/Natural_Hazards\/MapServer\/64\//, "liquefaction"],
    [/Natural_Hazards\/MapServer\/23\//, "wildfire"],
    [/Boundary\/MapServer\/12\//, "schools"],
    [/Boundary\/MapServer\/3\//, "neighborhood"],
    [/Boundary\/MapServer\/10\//, "city"],
    [/Hazard\/MapServer\/2\//, "deposits"],
    [/PBOT_Planning\/MapServer\/75\//, "waivers"],
    [/PlanningDevelopment\/MapServer\/22\//, "lids"],
    [/PBOT_Assets\/MapServer\/139\//, "streets"],
    [/BDS_Short_Term_Rental_Locations\/MapServer\/7\//, "rentals"],
    [/Taxlots_Orion_Public\/MapServer\/0\//, "county"],
    [/Westside_Wildfire\/MapServer\/6\//, "county-then"],
  ];
  const name = table.find(([pattern]) => pattern.test(pathname))?.[1];
  if (name === undefined) throw new Error(`unexpected request ${url}`);
  return fixture(name);
}

function renderCard(place: { lat: number; lng: number; name?: string }) {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <PropertyCard place={place} />
    </QueryClientProvider>,
  );
}

let fetchSpy: Mock<(url: string) => Promise<Response>>;
beforeEach(() => {
  FakeIntersectionObserver.instances = [];
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  fetchSpy = vi.fn((url: string) => Promise.resolve(new Response(answerFor(url), { status: 200 })));
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = () =>
  act(() => {
    FakeIntersectionObserver.instances.forEach((o) => {
      o.show();
    });
    return Promise.resolve();
  });

describe("PropertyCard", () => {
  it("asks nothing until it is scrolled into view, then only the city and the county", async () => {
    renderCard({ lat: 45.5382208, lng: -122.6257477, name: "2124 NE 36th Ave, Portland" });
    expect(screen.getByRole("heading", { level: 2, name: "Property" })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await open();
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(19);
    });
    for (const [url] of fetchSpy.mock.calls) {
      expect(["www.portlandmaps.com", "www3.multco.us"]).toContain(new URL(url).hostname);
    }
  });

  it("keeps its quiet second try while the pin view, which links from the same record, redraws", async () => {
    const isLot = (url: string) =>
      url.includes("/Taxlots/MapServer/0/") && !url.includes("returnCountOnly");
    let lotRequests = 0;
    fetchSpy.mockImplementation((url: string) =>
      isLot(url) && ++lotRequests === 1
        ? // (Not a refusal: those the city's queue asks again by itself.)
          Promise.resolve(new Response("not JSON", { status: 200 }))
        : Promise.resolve(new Response(answerFor(url), { status: 200 })),
    );
    const place = { lat: 45.5382208, lng: -122.6257477, name: "2124 NE 36th Ave, Portland" };
    const client = new QueryClient();
    // Only the pin view redraws, as when the time slider moves.
    const PinView = () => {
      const [redraws, setRedraws] = useState(0);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setRedraws(redraws + 1);
            }}
          >
            Redraw
          </button>
          <PinLinks place={place} className={`redraw-${String(redraws)}`} />
        </>
      );
    };
    const { container } = render(
      <QueryClientProvider client={client}>
        <PinView />
        <PropertyCard place={place} />
      </QueryClientProvider>,
    );
    const pinLink = (site: string) =>
      container.querySelector(`[class*="redraw-"] a[aria-label="Open on ${site}"]`);
    // Before the record: the city's own address search, and nothing asked.
    expect(pinLink("PortlandMaps")).toHaveAttribute(
      "href",
      "https://www.portlandmaps.com/search/?query=2124+NE+36th+Ave",
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    await open();
    await vi.waitFor(() => {
      expect(lotRequests).toBe(1);
    });
    // Let the section's other answers settle, well within the wait before the second try.
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(lotRequests).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Redraw" }));
    await vi.waitFor(
      () => {
        expect(lotRequests).toBe(2);
      },
      { timeout: 4_000 },
    );
    // With the record, the pin view links to the exact page too.
    await vi.waitFor(() => {
      expect(pinLink("PortlandMaps")).toHaveAttribute(
        "href",
        "https://www.portlandmaps.com/detail/property/R291657_did/",
      );
    });
  });

  it("shows the record at the test house, with links out", async () => {
    renderCard({ lat: 45.5382208, lng: -122.6257477, name: "2124 NE 36th Ave, Portland" });
    await open();
    expect((await screen.findAllByRole("heading", { level: 3 })).map((h) => h.textContent)).toEqual(
      [
        "At a glance",
        "Lived in or rented",
        "Worth asking about",
        "Work on record",
        "Complaints and code cases",
        "Compare with the listing",
        "Major systems, last permit",
        "Street, zoning, hazards and schools",
      ],
    );
    const zillow = await screen.findByRole("link", { name: /Open on Zillow/ });
    expect(zillow).toHaveAttribute(
      "href",
      "https://www.zillow.com/homes/2124-NE-36th-Ave-Portland-OR-97212_rb/",
    );
    expect(zillow).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: /Open on PortlandMaps/ })).toHaveAttribute(
      "href",
      "https://www.portlandmaps.com/detail/property/R291657_did/",
    );
    const sale = screen.getByRole("region", { name: "At a glance" });
    await within(sale).findByText("EXAMPLE HOLDINGS LLC");
    expect(sale).toHaveTextContent("$691,520");
    expect(sale).toHaveTextContent("no sale on file");
    const systems = screen.getByRole("region", { name: "Major systems, last permit" });
    await within(systems).findByText(/Replace oil fired furnace/);
    const ask = screen.getByRole("region", { name: "Worth asking about" });
    await within(ask).findByText("Oil heat in the history");
    expect(ask).toHaveTextContent("No seismic retrofit on file");
    const ground = screen.getByRole("region", { name: "Street, zoning, hazards and schools" });
    await within(ground).findByText(/R5 · Residential 5,000/);
    expect(ground).toHaveTextContent("Grant Park");
    expect(ground).toHaveTextContent("Asphalt, condition 43/100 (2020), maintained by the city");
    expect(ground).toHaveTextContent("AssessmentsNone on record");
    expect(ground).toHaveTextContent("Not on a mapped past landslide");
  });

  it("without the city's permits, shows the county's half and offers another try", async () => {
    fetchSpy.mockImplementation((url) =>
      Promise.resolve(
        url.includes("/BDS_Permit/")
          ? new Response("busy", { status: 400 })
          : new Response(answerFor(url), { status: 200 }),
      ),
    );
    renderCard({ lat: 45.5382208, lng: -122.6257477, name: "2124 NE 36th Ave, Portland" });
    await open();
    const part = await screen.findByRole("region", { name: "Lived in or rented" });
    await within(part).findByText(/^The records read so far/, undefined, { timeout: 8_000 });
    expect(part).toHaveTextContent("EXAMPLE HOLDINGS LLC: since");
    expect(part).toHaveTextContent("could not all be loaded just now");
    expect(within(part).getByRole("button", { name: "Try again" })).toBeVisible();
    // The questions are asked again, quietly, before the card gives up on them.
  }, 10_000);

  it("in a suburb inside the box (Milwaukie): asks the city limits only, and says so", async () => {
    fetchSpy.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes("Boundary/MapServer/10/")
          ? new Response(JSON.stringify({ features: [{ attributes: { CITYNAME: "Milwaukie" } }] }))
          : new Response(answerFor(url)),
      ),
    );
    renderCard({ lat: 45.4462, lng: -122.6393, name: "10722 SE Main St, Milwaukie" });
    await open();
    await screen.findByText(/Milwaukie is outside the City of Portland/);
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Nothing in the record stands out/)).toBeNull();
  });

  it("outside Portland: says where records exist, and asks nothing", async () => {
    renderCard({ lat: 37.7912, lng: -122.4301, name: "2200 Sacramento Street, San Francisco" });
    await open();
    expect(screen.getByText(/cover Portland addresses only/)).toBeInTheDocument();
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    // A street address still gets its listing link.
    expect(screen.getByRole("link", { name: /Open on Zillow/ })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
