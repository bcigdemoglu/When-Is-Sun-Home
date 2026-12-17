// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropertyCard } from "./PropertyCard";

const FIXTURES = path.join(__dirname, "..", "..", "..", "tests", "e2e", "fixtures", "property");
const fixture = (name: string) => fs.readFileSync(path.join(FIXTURES, `${name}.json`), "utf8");

/** An IntersectionObserver the test drives: `show()` brings every observed element into view. */
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.instances.push(this);
  }
  observe() {}
  disconnect() {}
  show() {
    this.callback(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

/** The city's answers at the test house, by service. */
function answerFor(url: string): string {
  const path = new URL(url).pathname;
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
  ];
  const name = table.find(([pattern]) => pattern.test(path))?.[1];
  if (!name) throw new Error(`unexpected request ${url}`);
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

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  FakeIntersectionObserver.instances = [];
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  fetchSpy = vi.fn(async (url: string) => new Response(answerFor(String(url)), { status: 200 }));
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = () => act(async () => FakeIntersectionObserver.instances.forEach((o) => o.show()));

describe("PropertyCard", () => {
  it("asks nothing until it is scrolled into view, then only the city, never for the owner's address", async () => {
    renderCard({ lat: 45.5382208, lng: -122.6257477, name: "2124 NE 36th Ave, Portland" });
    expect(screen.getByRole("heading", { level: 2, name: "Property" })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await open();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(15));
    for (const [url] of fetchSpy.mock.calls) {
      expect(new URL(String(url)).hostname).toBe("www.portlandmaps.com");
      expect(String(url)).not.toMatch(/OWNERADDR|OWNERCITY|OWNERSTATE|OWNERZIP/);
    }
  });

  it("shows the record at the test house, with links out", async () => {
    renderCard({ lat: 45.5382208, lng: -122.6257477, name: "2124 NE 36th Ave, Portland" });
    await open();
    expect((await screen.findAllByRole("heading", { level: 3 })).map((h) => h.textContent)).toEqual(
      [
        "At a glance",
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

  it("in a suburb inside the box (Milwaukie): asks the city limits only, and says so", async () => {
    fetchSpy.mockImplementation(async (url: string) =>
      /Boundary\/MapServer\/10\//.test(String(url))
        ? new Response(JSON.stringify({ features: [{ attributes: { CITYNAME: "Milwaukie" } }] }))
        : new Response(answerFor(String(url))),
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
