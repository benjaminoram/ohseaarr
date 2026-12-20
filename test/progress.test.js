import { describe, it, expect } from "vitest";
import {
  STEP, STEP_STATE, PAGE_STATE, createTracker, stepOf, startStep, addWork, advance, closeStep, completeStep, bump, bumpReader,
  setPage, stepFraction, overallFraction, timing, describeCount, describeCounts, describeReaders, pageRanges
} from "../js/progress.js";
import { downloadProgress } from "../js/ocr/download-progress.js";
import { formatDuration } from "../js/format.js";

const full = () => createTracker({ pageCount: 4, ocr: true, compress: false, findInk: true, claude: true }, 0);

describe("progress tracker", () => {
  it("lists only the steps this run has", () => {
    expect(full().steps.map(s => s.id)).toEqual([STEP.RENDER, STEP.TESSERACT, STEP.INK, STEP.HANDWRITING, STEP.CLAUDE, STEP.BUILD, STEP.SUMMARY]);
    const compressOnly = createTracker({ pageCount: 2, ocr: false, compress: true });
    expect(compressOnly.steps.map(s => s.id)).toEqual([STEP.RENDER, STEP.SAVE]);
    expect(compressOnly.steps[0].label).toBe("Compress pages");
  });

  it("completes a fixed-size step when its count is reached", () => {
    const t = full();
    advance(t, STEP.RENDER, 3);
    expect(stepOf(t, STEP.RENDER).state).toBe(STEP_STATE.ACTIVE);
    expect(describeCount(stepOf(t, STEP.RENDER))).toBe("3 of 4 pages");
    advance(t, STEP.RENDER);
    expect(stepOf(t, STEP.RENDER).state).toBe(STEP_STATE.DONE);
  });

  it("keeps a growing step open until it is closed, and projects its size from the upstream step", () => {
    const t = full(), hw = stepOf(t, STEP.HANDWRITING);
    advance(t, STEP.INK, 1); addWork(t, STEP.HANDWRITING, 10); advance(t, STEP.HANDWRITING, 10);
    expect(hw.state).toBe(STEP_STATE.ACTIVE);
    expect(describeCount(hw)).toBe("10 of 10 lines so far");
    expect(stepFraction(t, hw)).toBeCloseTo(0.25);   // 1 of 4 pages seen, so about 40 lines expected
    closeStep(t, STEP.HANDWRITING);
    expect(hw.state).toBe(STEP_STATE.DONE);
  });

  it("marks a growing step with no work as none needed once closed", () => {
    const t = full(), claude = stepOf(t, STEP.CLAUDE);
    expect(describeCount(claude)).toBe("");
    closeStep(t, STEP.CLAUDE);
    expect(claude.state).toBe(STEP_STATE.DONE);
    expect(describeCount(claude)).toBe("none needed");
  });

  it("never lets the overall fraction go backwards", () => {
    const t = full();
    startStep(t, STEP.HANDWRITING); advance(t, STEP.TESSERACT, 4); advance(t, STEP.INK, 4);
    addWork(t, STEP.HANDWRITING, 2); advance(t, STEP.HANDWRITING, 2);
    const before = overallFraction(t);
    addWork(t, STEP.HANDWRITING, 50);
    expect(overallFraction(t)).toBe(before);
    for (const s of t.steps) { if (s.closed) advance(t, s.id, s.total - s.done); else closeStep(t, s.id); }
    advance(t, STEP.HANDWRITING, 50); completeStep(t, STEP.BUILD); completeStep(t, STEP.SUMMARY);
    expect(overallFraction(t)).toBe(1);
  });

  it("counts outcomes and readings", () => {
    const t = full();
    bumpReader(t, STEP.HANDWRITING, "TrOCR small"); bumpReader(t, STEP.HANDWRITING, "TrOCR small"); bumpReader(t, STEP.HANDWRITING, "TrOCR base");
    bump(t, STEP.HANDWRITING, "agreed", 3); bump(t, STEP.HANDWRITING, "disputed", 0);
    const hw = stepOf(t, STEP.HANDWRITING);
    expect(describeReaders(hw)).toBe("2 TrOCR small, 1 TrOCR base");
    expect(describeCounts(hw)).toBe("3 agreed");
  });

  it("ignores steps the run does not have", () => {
    const t = createTracker({ pageCount: 1, ocr: true, claude: false });
    expect(() => { addWork(t, STEP.CLAUDE, 3); advance(t, STEP.CLAUDE); closeStep(t, STEP.CLAUDE); bump(t, STEP.SAVE, "x"); }).not.toThrow();
    expect(() => advance(null, STEP.RENDER)).not.toThrow();
  });

  it("groups pages in the same state into ranges", () => {
    const t = createTracker({ pageCount: 6, ocr: true });
    for (const n of [1, 2, 3, 5]) setPage(t, n, PAGE_STATE.DONE);
    setPage(t, 99, PAGE_STATE.DONE);
    expect(pageRanges(t, PAGE_STATE.DONE)).toBe("1-3, 5");
    expect(pageRanges(t, PAGE_STATE.WAITING)).toBe("4, 6");
  });

  it("estimates time left only once there is enough to go on", () => {
    const t = full();
    t.shown = 0.25;
    expect(timing(t, 2000).remaining).toBeNull();
    expect(timing(t, 60000)).toEqual({ elapsed: 60000, remaining: 180000 });
  });
});

describe("downloadProgress", () => {
  it("combines the files of one model into one fraction", () => {
    const seen = [];
    const cb = downloadProgress((fraction, finished) => seen.push([fraction, finished]));
    cb({ status: "initiate", file: "a.onnx" });
    cb({ status: "progress", file: "a.onnx", loaded: 50, total: 100 });
    cb({ status: "progress", file: "b.json", loaded: 0, total: 100 });
    cb({ status: "done", file: "a.onnx" });
    cb({ status: "ready" });
    cb({ status: "progress", file: "c", loaded: 1, total: 2 });   // ignored after ready
    expect(seen).toEqual([[null, false], [0.5, false], [0.25, false], [0.5, false], [1, true]]);
  });
});

describe("formatDuration", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatDuration(4400)).toBe("4s");
    expect(formatDuration(125000)).toBe("2m 05s");
    expect(formatDuration(3780000)).toBe("1h 03m");
  });
});
