import { describe, it, expect } from "vitest";
import { editDistance, similarity, vote } from "../js/ocr/vote.js";
import { findDate } from "../js/text/dates.js";
import { keywordTitle, extractiveSummary } from "../js/text/keywords.js";
import { composeName, safeName, nameParts, downloadName } from "../js/naming.js";
import { toWinAnsi } from "../js/pdf/build.js";
import { formatSize } from "../js/format.js";
import { planThreads, makeLimiter } from "../js/concurrency.js";
import { swellProfile, swellSegment, advanceRow, rowPath } from "../js/ui/waves.js";
import { WAVE_ROWS } from "../js/constants.js";

describe("vote", () => {
  it("measures edit distance and similarity", () => {
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(similarity("Hello, World", "hello world")).toBe(1);
  });
  it("agrees when two readers match, preferring a confident Tesseract reading", () => {
    const r = vote([{ src: "Tesseract", text: "Total 100", conf: 80 }, { src: "TrOCR small", text: "total 100" }]);
    expect(r).toMatchObject({ agreed: true, text: "Total 100" });
  });
  it("reports disagreement and picks the medoid", () => {
    const r = vote([{ src: "Tesseract", text: "abc", conf: 20 }, { src: "TrOCR small", text: "xyz qrs" }, { src: "TrOCR base", text: "abd" }]);
    expect(r.agreed).toBe(false);
    expect(r.text).toBe("abc");
  });
  it("handles no and single readings", () => {
    expect(vote([{ src: "a", text: "" }]).how).toBe("no reading");
    expect(vote([{ src: "a", text: "only" }]).how).toBe("single reader");
  });
});

describe("findDate", () => {
  it("reads ISO, named and numeric dates", () => {
    expect(findDate("on 2024-03-14 we", true)).toBe("2024-03-14");
    expect(findDate("14 March 2024", true)).toBe("2024-03-14");
    expect(findDate("March 14th, 2024", true)).toBe("2024-03-14");
  });
  it("follows the day/month preference for ambiguous numeric dates", () => {
    expect(findDate("03/04/2024", true)).toBe("2024-04-03");
    expect(findDate("03/04/2024", false)).toBe("2024-03-04");
    expect(findDate("25/04/2024", false)).toBe("2024-04-25");
  });
  it("returns an empty string when there is no date", () => {
    expect(findDate("nothing here", true)).toBe("");
  });
});

describe("keywords", () => {
  const text = "Harbor Supply invoice. Harbor Supply requests payment of the invoice amount. Payment is due soon.";
  it("builds a short title from the most important words", () => {
    const t = keywordTitle(text, 3).split(" ");
    expect(t).toHaveLength(3);
    expect(t).toContain("Harbor");
  });
  it("summarises extractively", () => {
    expect(extractiveSummary(text).length).toBeGreaterThan(0);
  });
});

describe("naming", () => {
  it("strips unsafe characters", () => {
    expect(safeName("../a/b:c*.pdf")).toBe("abc.pdf");
  });
  it("composes a name from the enabled parts", () => {
    const file = { name: "Scan.pdf", date: "2024-03-14", titlePhrase: "Invoice Harbor Supply", pageCount: 2 };
    expect(composeName(file, " - ")).toBe("2024-03-14 - Invoice Harbor Supply");
    expect(composeName(file, "_")).toBe("2024-03-14_Invoice_Harbor_Supply");
    nameParts.find(p => p.id === "pages").on = true;
    expect(composeName(file, " - ")).toBe("2024-03-14 - Invoice Harbor Supply - 2 pages");
    nameParts.find(p => p.id === "pages").on = false;
  });
  it("names compress-only files and falls back to the original name", () => {
    expect(composeName({ name: "a.pdf", ocrSkipped: true }, " - ")).toBe("a compressed");
  });
  it("uses the edited name for downloads", () => {
    expect(downloadName({ name: "x.pdf", exportName: "My file" })).toBe("My file.pdf");
    expect(downloadName({ name: "x.pdf" })).toBe("x searchable.pdf");
  });
});

describe("toWinAnsi", () => {
  const font = { encodeText: ch => { if (ch.charCodeAt(0) > 255) throw new Error("unsupported"); } };
  it("replaces typographic characters and strips unsupported accents", () => {
    expect(toWinAnsi("\u201cquoted\u201d \u2013 ok", font)).toBe('"quoted" - ok');
    expect(toWinAnsi("\u0105", font)).toBe("a");
  });
});

describe("formatSize", () => {
  it("formats KB and MB", () => {
    expect(formatSize(2048)).toBe("2 KB");
    expect(formatSize(3 * 1048576)).toBe("3.0 MB");
  });
});

describe("planThreads", () => {
  it("gives Tesseract about half the cores, up to its cap", () => {
    expect(planThreads({ cores: 8, isolated: false, webGpu: false }).tesseractWorkers).toBe(4);
    expect(planThreads({ cores: 2, isolated: false, webGpu: false }).tesseractWorkers).toBe(1);
    expect(planThreads({ cores: 32, isolated: false, webGpu: false }).tesseractWorkers).toBe(4);
  });
  it("uses one multi-threaded model worker when isolated, else a few single-threaded ones", () => {
    expect(planThreads({ cores: 8, isolated: true, webGpu: false })).toMatchObject({ modelWorkers: 1, modelThreads: 4 });
    expect(planThreads({ cores: 4, isolated: true, webGpu: false })).toMatchObject({ modelWorkers: 1, modelThreads: 3 });
    expect(planThreads({ cores: 8, isolated: false, webGpu: false })).toMatchObject({ modelWorkers: 2, modelThreads: 1 });
    expect(planThreads({ cores: 2, isolated: false, webGpu: false })).toMatchObject({ modelWorkers: 1, modelThreads: 1 });
    expect(planThreads({ cores: 8, isolated: false, webGpu: true })).toMatchObject({ modelWorkers: 1, modelThreads: 1 });
  });
});

describe("makeLimiter", () => {
  it("never runs more than the limit at once and returns each result", async () => {
    const limit = makeLimiter(2);
    let running = 0, peak = 0;
    const task = v => async () => { running++; peak = Math.max(peak, running); await new Promise(r => setTimeout(r, 5)); running--; return v; };
    const out = await Promise.all([1, 2, 3, 4, 5].map(v => limit(task(v))));
    expect(out).toEqual([1, 2, 3, 4, 5]);
    expect(peak).toBe(2);
  });
  it("keeps going after a task fails", async () => {
    const limit = makeLimiter(1);
    await expect(limit(async () => { throw new Error("x"); })).rejects.toThrow("x");
    await expect(limit(async () => 7)).resolves.toBe(7);
  });
});

describe("waves", () => {
  const seeded = seed => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  it("starts and ends each cycle as the same low swell, so the loop is seamless", () => {
    for (const breaks of [true, false]) {
      const a = swellProfile(0, breaks), b = swellProfile(1, breaks);
      expect(a.h).toBeCloseTo(b.h); expect(a.pk).toBeCloseTo(b.pk); expect(b.c).toBe(0);
    }
  });
  it("curls only on a breaking swell, and the curl peaks before it crashes", () => {
    expect(swellProfile(0.6, false).c).toBe(0);
    expect(swellProfile(0.7, true).c).toBeGreaterThan(0.9);
    expect(swellProfile(0.97, true).c).toBeLessThan(0.2);
    expect(swellProfile(0.97, true).h).toBeLessThan(0.3);
  });
  it("ends each swell segment on the baseline and stays inside the row", () => {
    for (const row of WAVE_ROWS) for (let i = 0; i <= 20; i++) for (const breaks of [true, false]) {
      const seg = swellSegment(100, row.swell, row.baseline, row.amp * 1.35, i / 20, breaks);
      const nums = seg.replace(/C/g, " ").split(/\s+/).filter(Boolean).map(Number);
      expect(nums.at(-2)).toBeCloseTo(100 + row.swell); expect(nums.at(-1)).toBe(row.baseline);
      for (let k = 1; k < nums.length; k += 2) { expect(nums[k]).toBeGreaterThanOrEqual(0); expect(nums[k]).toBeLessThanOrEqual(row.height); }
    }
  });
  it("keeps a row covering the width as it travels", () => {
    const row = WAVE_ROWS[0], state = { swells: [] }, rng = seeded(7);
    for (let t = 0; t < 600; t++) advanceRow(state, row, 0.1, 1000, rng);
    expect(state.swells[0].x).toBeLessThanOrEqual(0);
    expect(rowPath(state, row, 1000).end).toBeGreaterThanOrEqual(1000);
    expect(state.swells.length).toBeLessThan(20);
  });
});
