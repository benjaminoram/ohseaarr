import { describe, it, expect } from "vitest";
import { editDistance, similarity, vote } from "../js/ocr/vote.js";
import { findDate } from "../js/text/dates.js";
import { keywordTitle, extractiveSummary } from "../js/text/keywords.js";
import { composeName, safeName, nameParts, downloadName } from "../js/naming.js";
import { toWinAnsi } from "../js/pdf/build.js";
import { formatSize } from "../js/format.js";
import { planThreads, makeLimiter } from "../js/concurrency.js";
import { wavePath } from "../js/ui/waves.js";
import { WAVE_ROWS, WAVE_TILE_WIDTH } from "../js/constants.js";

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

describe("wavePath", () => {
  const seeded = seed => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  it("is deterministic for a seed, differs between seeds, and ends at the baseline so tiles join", () => {
    const row = WAVE_ROWS[0];
    expect(wavePath(row, seeded(1))).toBe(wavePath(row, seeded(1)));
    expect(wavePath(row, seeded(1))).not.toBe(wavePath(row, seeded(2)));
    const d = wavePath(row, seeded(3));
    expect(d.startsWith(`M0 ${row.baseline}`)).toBe(true);
    expect(d.endsWith(`${WAVE_TILE_WIDTH} ${row.baseline}`)).toBe(true);
  });
  it("keeps every point inside the row's height", () => {
    for (const row of WAVE_ROWS) for (let seed = 1; seed <= 20; seed++) {
      const nums = wavePath(row, seeded(seed)).replace(/[MC]/g, " ").split(/\s+/).filter(Boolean).map(Number);
      for (let i = 1; i < nums.length; i += 2) { expect(nums[i]).toBeGreaterThanOrEqual(0); expect(nums[i]).toBeLessThanOrEqual(row.height); }
    }
  });
});
