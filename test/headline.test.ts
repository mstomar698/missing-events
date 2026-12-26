import { describe, expect, it } from "vitest";
import { headline } from "../lib/headline.ts";

const quiet = { alerts: 0, down: false, retrying: 0, waiting: 0, held: 0, nowhere: 0, empty: false };

describe("the overview's headline", () => {
  it("says deliveries failed and are being retried, not that they are on the way", () => {
    expect(headline({ ...quiet, waiting: 6, retrying: 6 })).toBe("6 deliveries failed and are being retried");
    expect(headline({ ...quiet, waiting: 1, retrying: 1 })).toBe("1 delivery failed and is being retried");
    expect(headline({ ...quiet, waiting: 9, retrying: 2, down: true })).toBe("2 deliveries failed and are being retried");
  });

  it("does not claim all is accounted for before anything has arrived", () => {
    expect(headline({ ...quiet, empty: true })).toBe("Nothing has arrived yet");
    expect(headline({ ...quiet, empty: true, alerts: 1 })).toBe("1 thing needs you");
  });

  it("keeps what needs her first", () => {
    expect(headline({ ...quiet, alerts: 2, retrying: 6 })).toBe("2 things need you");
    expect(headline({ ...quiet, down: true, waiting: 4 })).toBe("Recovering on its own");
    expect(headline({ ...quiet, waiting: 3 })).toBe("3 deliveries are on the way");
    expect(headline({ ...quiet, nowhere: 1 })).toBe("1 event has not gone to any app");
    expect(headline(quiet)).toBe("Everything received is accounted for");
  });
});
