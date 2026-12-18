import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, req } from "./client";

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

describe("req", () => {
  it("waits out an API reload (502s, then a refused connection) and returns the answer", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(reply(502))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(reply(200, { logged: 8 }));
    vi.stubGlobal("fetch", f);
    await expect(req("/api/starred/log", { method: "POST" }, [0, 0, 0])).resolves.toEqual({ logged: 8 });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("gives up with a plain message when the API stays down", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(502)));
    const e = (await req("/api/meta", undefined, [0, 0]).catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.message).toMatch(/restarting/);
  });

  it("does not retry real errors from the API", async () => {
    const f = vi.fn().mockResolvedValue(reply(400, { error: "Bad date" }));
    vi.stubGlobal("fetch", f);
    await expect(req("/api/meta", undefined, [0, 0])).rejects.toThrow("Bad date");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
