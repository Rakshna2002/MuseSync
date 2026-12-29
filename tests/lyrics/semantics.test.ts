import { describe, expect, it } from "vitest";
import { analyzeLine, analyzeLyrics } from "../../src/lyrics/narrative/semantics";
import { NarrativeRenderer, feelingPalette, narrativePalette } from "../../src/lyrics/narrative/narrativeRenderer";
import { hslToRgb } from "../../src/shared/color";
import { audioDerivedPalette } from "../../src/ambient/renderer/audioPalette";

describe("lyric sentiment and motifs", () => {
  it("separates happy, sad and neutral lines", () => {
    const happy = analyzeLine("What a beautiful sunny day, I feel alive and joyful!");
    const sad = analyzeLine("I am lonely and broken, crying in the dark");
    const neutral = analyzeLine("The clock reads four");
    expect(happy.mood).toBe("uplifting");
    expect(happy.valence).toBeGreaterThan(0.2);
    expect(sad.mood).toBe("dark");
    expect(sad.valence).toBeLessThan(-0.2);
    expect(neutral.mood).toBe("neutral");
  });

  it("understands negation", () => {
    const positive = analyzeLine("I am happy");
    const negated = analyzeLine("I am not happy");
    expect(negated.valence).toBeLessThan(positive.valence);
  });

  it("picks motifs from keywords, not a fixed mapping", () => {
    expect(analyzeLine("A haunted home with a flickering light").motif).toBe("haunted");
    expect(analyzeLine("Swords clash in the battle tonight").motif).toBe("battle");
    expect(analyzeLine("I will always love you, sweetheart").motif).toBe("love");
    expect(analyzeLine("The ocean waves break on the shore").motif).toBe("ocean");
    expect(analyzeLine("Just counting every passing hour").motif).toBe("none");
  });

  it("carries a motif softly into a following line for visual continuity", () => {
    const plans = analyzeLyrics(["A ghost is in the hallway", "And I can hear it calling", "Then the morning comes"]);
    expect(plans[0].motif).toBe("haunted");
    expect(plans[1].motif).toBe("haunted");
    expect(plans[1].inheritedMotif).toBe(true);
    expect(plans[1].motifStrength).toBeLessThan(plans[0].motifStrength);
    // The motif fades out after more unrelated lines.
    expect(plans[2].motif).toBe("none");
  });
});

describe("speakers and dialogue", () => {
  it("detects two labelled speakers and removes labels from displayed text", () => {
    const plans = analyzeLyrics(["A: Are you ready?", "B: I was born ready", "A: Then let us go"]);
    expect(plans[0].speaker).toBe("A");
    expect(plans[0].speakerIndex).toBe(0);
    expect(plans[0].displayText).toBe("Are you ready?");
    expect(plans[1].speaker).toBe("B");
    expect(plans[1].speakerIndex).toBe(1);
    expect(plans[2].speakerIndex).toBe(0);
    expect(plans.every((p) => p.dialogue)).toBe(true);
  });

  it("treats quoted lines as a conversation and alternates voices", () => {
    const plans = analyzeLyrics(['"Where are you going?"', '"Far away from here"']);
    expect(plans[0].speaker).toBe("Voice A");
    expect(plans[1].speaker).toBe("Voice B");
    expect(plans[0].dialogue).toBe(true);
    expect(plans[1].dialogue).toBe(true);
  });

  it("does not invent dialogue for ordinary lines", () => {
    const plans = analyzeLyrics(["Just a normal lyric line", "Another normal line here"]);
    expect(plans.every((p) => p.speaker === null && p.speakerIndex === -1 && !p.dialogue)).toBe(true);
  });
});

describe("narrative colour and light palette", () => {
  it("blends toward the album palette with art influence", () => {
    const plan = analyzeLine("I feel so happy and alive");
    const album = [
      { r: 20, g: 30, b: 220 },
      { r: 20, g: 30, b: 220 },
      { r: 20, g: 30, b: 220 },
    ];
    const noArt = narrativePalette(plan, album, 0);
    const fullArt = narrativePalette(plan, album, 1);
    const feeling = feelingPalette(plan.valence);
    // With no art influence the colour is the sentiment colour (after the small mood adjustment).
    expect(noArt[0].r).toBeGreaterThan(feeling[0].r * 0.93);
    expect(noArt[0].b).toBeLessThan(feeling[0].b + 20);
    // Full art influence moves the colour to the blue cover palette.
    expect(fullArt[0].b).toBeGreaterThan(noArt[0].b + 60);
    expect(fullArt[0].r).toBeLessThan(noArt[0].r - 60);
  });

  it("derives a non-empty, deterministic audio palette", () => {
    const a = audioDerivedPalette(1000, 0.4, 0.6);
    const b = audioDerivedPalette(1000, 0.4, 0.6);
    expect(a).toEqual(b);
    expect(a).toHaveLength(3);
    for (const c of a) {
      expect(c.r).toBeGreaterThanOrEqual(0);
      expect(c.r).toBeLessThanOrEqual(255);
    }
  });

  it("has a working narrative renderer object", () => {
    const renderer = new NarrativeRenderer();
    expect(typeof renderer.draw).toBe("function");
    renderer.resetScene();
    // HSL helper sanity used for feeling palettes.
    const rgb = hslToRgb(0, 1, 0.5);
    expect(Math.round(rgb.r)).toBe(255);
    expect(Math.round(rgb.g)).toBe(0);
  });
});
