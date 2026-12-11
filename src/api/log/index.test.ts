import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  setSystemTime,
  spyOn,
  test,
} from "bun:test";

import { log, set_log_level } from "./index";

describe("log", () => {
  const debug = spyOn(console, "debug").mockImplementation(() => {});
  const info = spyOn(console, "info").mockImplementation(() => {});

  beforeAll(() => {
    setSystemTime(new Date("2026-12-11T09:00:00.000Z"));
  });
  afterEach(() => {
    set_log_level("info");
    debug.mockClear();
    info.mockClear();
  });

  afterAll(() => {
    debug.mockRestore();
    info.mockRestore();
    setSystemTime();
  });

  test("drops debug lines at the default info level", () => {
    log("debug", { event: "auth.rejected" });
    log("info", { event: "http.request" });
    expect(debug).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      '{"level":"info","timestamp":"2026-12-11T09:00:00.000Z","event":"http.request"}',
    );
  });

  test("emits debug lines once LOG_LEVEL is debug", () => {
    set_log_level("debug");
    log("debug", { event: "auth.rejected", reason: "invalid_signature" });
    expect(debug).toHaveBeenCalledWith(
      '{"level":"debug","timestamp":"2026-12-11T09:00:00.000Z","event":"auth.rejected","reason":"invalid_signature"}',
    );
  });

  test("drops info lines at the error level", () => {
    set_log_level("error");
    log("info", { event: "http.request" });
    expect(info).not.toHaveBeenCalled();
  });
});
