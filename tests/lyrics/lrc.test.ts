import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { formatTime, parseLrc, parsePlainLyrics, toMs } from "../../src/lyrics/parser/lrc";

const here = dirname(fileURLToPath(import.meta.url));

describe("LRC timestamp conversion", () => {
  it("converts mm:ss.xx, mm:ss.xxx and m:ss", () => {
    expect(toMs("01", "02", "34")).toBe(62340);
    expect(toMs("1", "02", "345")).toBe(62345);
    expect(toMs("0", "05")).toBe(5000);
  });

  it("formats times", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65400)).toBe("1:05");
  });
});

describe("parseLrc standard format", () => {
  const text = "[ar:Artist]\n[ti:Song]\n[00:01.00]Hello world\n[00:05.50]Second line\n";
  const parsed = parseLrc(text);

  it("is marked synced with two lines", () => {
    expect(parsed.synced).toBe(true);
    expect(parsed.lines).toHaveLength(2);
  });

  it("parses metadata", () => {
    expect(parsed.meta.artist).toBe("Artist");
    expect(parsed.meta.title).toBe("Song");
  });

  it("parses times and text", () => {
    expect(parsed.lines[0].time).toBe(1000);
    expect(parsed.lines[0].text).toBe("Hello world");
    expect(parsed.lines[1].time).toBe(5500);
    expect(parsed.lines[0].words).toBeNull();
  });

  it("sets line end to the next line start", () => {
    expect(parsed.lines[0].end).toBe(5500);
    expect(parsed.lines[1].end).toBeGreaterThan(5500);
  });
});

describe("parseLrc multiple timestamps per line", () => {
  const parsed = parseLrc("[00:10.00][01:10.00]Chorus line\n");
  it("creates one entry per timestamp", () => {
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].time).toBe(10000);
    expect(parsed.lines[1].time).toBe(70000);
    expect(parsed.lines[1].text).toBe("Chorus line");
  });
});

describe("parseLrc enhanced word timestamps", () => {
  const parsed = parseLrc("[00:05.00]<00:05.00>should <00:05.40>know <00:05.90>that!\n");
  it("keeps word timings", () => {
    const line = parsed.lines[0];
    expect(line.words).not.toBeNull();
    expect(line.words!.map((w) => w.time)).toEqual([5000, 5400, 5900]);
    expect(line.text).toBe("should know that!");
  });

  it("keeps punctuation with its word", () => {
    expect(parsed.lines[0].words![2].text).toBe("that!");
  });

  it("does not create word timings for line-only lyrics", () => {
    const plain = parseLrc("[00:01.00]no word tags here\n");
    expect(plain.lines[0].words).toBeNull();
  });
});

describe("parseLrc offset", () => {
  it("applies a positive offset by showing lyrics sooner", () => {
    const parsed = parseLrc("[offset:500]\n[00:02.00]Shifted\n");
    expect(parsed.lines[0].time).toBe(1500);
  });

  it("applies a negative offset by showing lyrics later", () => {
    const parsed = parseLrc("[offset:-250]\n[00:02.00]Delayed\n");
    expect(parsed.lines[0].time).toBe(2250);
  });

  it("shifts word timestamps too", () => {
    const parsed = parseLrc("[offset:100]\n[00:02.00]<00:02.00>a <00:02.50>b\n");
    expect(parsed.lines[0].words![0].time).toBe(1900);
    expect(parsed.lines[0].words![1].time).toBe(2400);
  });
});

describe("parseLrc robustness", () => {
  it("handles BOM and CRLF", () => {
    const parsed = parseLrc("\uFEFF[00:01.00]One\r\n[00:03.00]Two\r\n");
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[1].text).toBe("Two");
  });

  it("keeps unsynced text as plain lines", () => {
    const parsed = parseLrc("Just some text\nWithout timestamps\n");
    expect(parsed.synced).toBe(false);
    expect(parsed.plainLines).toEqual(["Just some text", "Without timestamps"]);
  });

  it("handles empty input", () => {
    const parsed = parseLrc("");
    expect(parsed.synced).toBe(false);
    expect(parsed.lines).toHaveLength(0);
    expect(parsed.plainLines).toHaveLength(0);
  });

  it("sorts out-of-order timestamps", () => {
    const parsed = parseLrc("[00:09.00]Later\n[00:02.00]Earlier\n");
    expect(parsed.lines[0].text).toBe("Earlier");
    expect(parsed.lines[1].text).toBe("Later");
  });

  it("handles unicode text", () => {
    const parsed = parseLrc("[00:01.00]日本語の歌詞 — café naïve ✓\n");
    expect(parsed.lines[0].text).toBe("日本語の歌詞 — café naïve ✓");
  });

  it("parsePlainLyrics splits lines", () => {
    const p = parsePlainLyrics("line a\n\nline b");
    expect(p.synced).toBe(false);
    expect(p.plainLines).toEqual(["line a", "", "line b"]);
  });
});

describe("sample fixture file", () => {
  const parsed = parseLrc(readFileSync(join(here, "fixtures", "sample.lrc"), "utf8"));
  it("parses all timed lines including the repeated chorus", () => {
    expect(parsed.synced).toBe(true);
    expect(parsed.lines).toHaveLength(6);
    expect(parsed.meta.title).toBe("Muse Demo");
    expect(parsed.lines.filter((l) => l.text === "Repeated chorus line").map((l) => l.time)).toEqual([14250, 74250]);
  });
  it("has word timing only for the enhanced line", () => {
    const wordLines = parsed.lines.filter((l) => l.words !== null);
    expect(wordLines).toHaveLength(1);
    expect(wordLines[0].words!.map((w) => w.text)).toEqual(["should", "know", "that!"]);
  });
  it("decodes unicode line", () => {
    const unicode = parsed.lines.find((l) => l.text.includes("Únïcødé"));
    expect(unicode).toBeDefined();
    expect(unicode!.time).toBe(20000);
  });
  it("orders lines by time including repeated timestamps", () => {
    expect(parsed.lines.map((l) => l.time)).toEqual([500, 5000, 9000, 14250, 20000, 74250]);
  });
});
