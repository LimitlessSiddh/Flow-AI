import { describe, expect, it } from "vitest";
import { openDb } from "@flow/db";
import { loadConfig, type ScanDeps } from "@flow/engine";
import type { LeagueSource } from "@flow/data";
import { buildApp } from "./app.js";

const empty = (league: "NBA" | "NFL" | "NHL"): LeagueSource => ({
  league,
  games: async () => [],
  teamResults: async () => [],
  roster: async () => [],
  playerLog: async () => [],
});
const deps: ScanDeps = {
  sources: { NBA: empty("NBA"), NFL: empty("NFL"), NHL: empty("NHL") },
  odds: null,
  espnLines: async () => [],
  research: null,
  now: () => new Date("2026-11-27T17:00:00Z"),
};

describe("api", () => {
  const app = buildApp({ db: openDb(":memory:"), cfg: loadConfig({}), deps });

  it("reports health and today's date in your time zone", async () => {
    const r = await app.inject("/api/health");
    expect(r.json()).toEqual({ ok: true, today: "2026-11-27" });
  });

  it("returns an empty board", async () => {
    const r = await app.inject("/api/board?date=2026-11-27");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ date: "2026-11-27", plays: [], games: [] });
  });

  it("validates dates and odds", async () => {
    expect((await app.inject("/api/board?date=nope")).statusCode).toBe(400);
    const r = await app.inject({ method: "PUT", url: "/api/plays/x/price", payload: { odds: "50" } });
    expect(r.statusCode).toBe(400);
  });

  it("runs a scan and reports it", async () => {
    const r = await app.inject({ method: "POST", url: "/api/scan", payload: {} });
    expect(r.statusCode).toBe(202);
    const { id } = r.json();
    await new Promise((res) => setTimeout(res, 100));
    const s = await app.inject(`/api/scan/${id}`);
    expect(s.json().status).toBe("done");
  });

  it("clears the Starred page and validates bulk requests", async () => {
    const r = await app.inject({ method: "POST", url: "/api/starred/clear", payload: { scope: "all" } });
    expect(r.json()).toEqual({ prev: [] });
    const bad = await app.inject({
      method: "POST",
      url: "/api/starred/clear",
      payload: { scope: "everything" },
    });
    expect(bad.statusCode).toBe(400);
    const undo = await app.inject({ method: "POST", url: "/api/starred/restore", payload: { prev: [] } });
    expect(undo.json()).toEqual({ ok: true });
  });

  it("saves settings", async () => {
    await app.inject({ method: "PUT", url: "/api/settings", payload: { oddsFormat: "decimal" } });
    const m = await app.inject("/api/meta");
    expect(m.json().settings.oddsFormat).toBe("decimal");
  });

  it("serves an empty record and a CSV", async () => {
    const r = await app.inject("/api/record?view=all");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ view: "all", to: "2026-11-27", stage: "none", stats: { plays: 0 } });
    const csv = await app.inject("/api/record.csv?view=picks");
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body.split("\n")[0]).toContain("outcome");
    expect((await app.inject("/api/record?view=nope")).statusCode).toBe(400);
  });

  it("serves an empty scorecard", async () => {
    const r = await app.inject("/api/scorecard");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      view: "all",
      stage: "too_early",
      overall: { plays: 0, verdict: "too_few" },
      segments: [],
      changes: [],
    });
    expect((await app.inject("/api/scorecard?view=picks&league=NHL")).statusCode).toBe(200);
    expect((await app.inject("/api/scorecard?from=yesterday")).statusCode).toBe(400);
  });

  it("explains picks it can't log", async () => {
    const bad = await app.inject({ method: "POST", url: "/api/picks", payload: { date: "2026-11-27" } });
    expect(bad.statusCode).toBe(400);
    const none = await app.inject({
      method: "POST",
      url: "/api/picks",
      payload: { date: "2026-11-27", league: "NBA", kind: "moneyline", subject: "Knicks" },
    });
    expect(none.statusCode).toBe(422);
    expect(none.json().error).toContain("No NBA games");
    const gone = await app.inject({ method: "POST", url: "/api/picks", payload: { playId: "nope" } });
    expect(gone.statusCode).toBe(422);
    expect((await app.inject({ method: "DELETE", url: "/api/picks/nope" })).statusCode).toBe(404);
  });

  it("saves research claims and notes, and checks what's sent", async () => {
    const post = (url: string, payload: object) => app.inject({ method: "POST", url, payload });
    const made = await post("/api/research", { claim: "  Home dogs win  ", sport: "NBA" });
    expect(made.statusCode).toBe(201);
    const { id } = made.json();
    const note = await post(`/api/research/${id}/notes`, { text: "Only in January" });
    expect(note.statusCode).toBe(201);
    const [r] = (await app.inject("/api/research")).json();
    expect(r).toMatchObject({ claim: "Home dogs win", verdict: "idea", started: "2026-11-27" });
    expect(r.updates.map((u: { text: string }) => u.text)).toEqual(["Home dogs win", "Only in January"]);

    expect((await post("/api/research", { claim: " ", sport: "NBA" })).statusCode).toBe(400);
    expect((await post("/api/research", { claim: "x", sport: "Golf" })).statusCode).toBe(400);
    expect((await post("/api/research/nope/notes", { text: "x" })).statusCode).toBe(404);
    const drop = (url: string) => app.inject({ method: "DELETE", url });
    expect((await drop(`/api/research/notes/${note.json().id}`)).statusCode).toBe(200);
    expect((await drop(`/api/research/${id}`)).statusCode).toBe(200);
    expect((await drop(`/api/research/${id}`)).statusCode).toBe(404);
    expect((await app.inject("/api/research")).json()).toEqual([]);
  });

  it("runs the climb: a bet, its result, a level up and an undo", async () => {
    const send = (method: "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
      app.inject({ method, url, payload });
    const bet = {
      date: "2026-11-27",
      stake: 1000,
      pays: 20000,
      result: "open",
      legs: ["Demo Skater over 2.5"],
    };
    const made = await send("POST", "/api/climb/bets", bet);
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ level: 1, balance: 1000, riding: 1000 });
    const { id } = made.json().entries[0];
    expect((await send("POST", "/api/climb/moves", { to: "up" })).statusCode).toBe(422);
    expect((await send("PATCH", `/api/climb/bets/${id}`, { result: "won" })).json().state).toBe("up");
    const up = (await send("POST", "/api/climb/moves", { to: "up" })).json();
    expect(up).toMatchObject({ level: 2, balance: 15000, cashedOut: 5000 });
    const undone = await send("DELETE", `/api/climb/log/${up.entries[0].id}`);
    expect(undone.json()).toMatchObject({ level: 1, balance: 20000 });
    const fixed = await send("PUT", "/api/climb/balance", { balance: 9650 });
    expect(fixed.json().balance).toBe(9650);
    expect((await app.inject("/api/climb")).json()).toEqual(fixed.json());

    expect((await send("POST", "/api/climb/bets", { ...bet, date: "2026-11-28" })).statusCode).toBe(422);
    expect((await send("POST", "/api/climb/bets", { ...bet, legs: [] })).statusCode).toBe(400);
    expect((await send("PUT", "/api/climb/bets/999", bet)).statusCode).toBe(404);
    expect((await send("DELETE", "/api/climb/log/nope")).statusCode).toBe(400);
  });
});
