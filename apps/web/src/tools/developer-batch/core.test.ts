import { describe, expect, it } from "vitest";
import { MAX_INPUT, runTool, toolIds } from "./core";
import manifest from "./tools.json";

describe("developer utilities", () => {
  it("registers one metadata entry for every canonical utility", () => {
    expect(manifest.map((item) => item.id).sort()).toEqual([...toolIds].sort());
    expect(new Set(manifest.map((item) => item.reference)).size).toBe(
      toolIds.length,
    );
  });
  it("encodes and decodes strictly ASCII decimal codes", () => {
    expect(runTool("ascii-converter", "A\n~", "encode")).toBe("65 10 126");
    expect(runTool("ascii-converter", "65, 10 126", "decode")).toBe("A\n~");
    expect(() => runTool("ascii-converter", "é", "encode")).toThrow(
      "only characters",
    );
    expect(() => runTool("ascii-converter", "128", "decode")).toThrow(
      "0 to 127",
    );
  });
  it("displays all 128 ASCII characters and filters by control names", () => {
    expect(runTool("ascii-table", "", "encode").split("\n")).toHaveLength(129);
    expect(runTool("ascii-table", "DEL", "encode")).toBe(
      "Dec\tHex\tCharacter\n127\t0x7f\tDEL",
    );
  });
  it("hex-encodes UTF-8 byte values, including non-BMP text", () => {
    expect(runTool("hex-encoder", "é🐈", "encode")).toBe("c3 a9 f0 9f 90 88");
  });
  it("hex-decodes UTF-8 byte values and rejects malformed or odd byte sequences", () => {
    expect(runTool("hex-decoder", "c3A9\nF0 9F 90 88", "encode")).toBe("é🐈");
    expect(runTool("hex-decoder", "ef bb bf 41", "encode")).toBe("\ufeffA");
    expect(() => runTool("hex-decoder", "ff", "encode")).toThrow(
      "not valid UTF-8",
    );
    expect(() => runTool("hex-decoder", "1ff", "encode")).toThrow("pairs");
  });
  it("encodes ordinary entities, decodes one layer, and keeps unknown names literal", () => {
    expect(runTool("html-entities", '& "<©>"', "encode")).toBe(
      "&amp; &quot;&lt;&#169;&gt;&quot;",
    );
    expect(
      runTool(
        "html-entities",
        "&amp;lt; &#x1f408; &copy; &unknown; &#xD800;",
        "decode",
      ),
    ).toBe("&lt; 🐈 © &unknown; \ufffd");
  });
  it("builds queries without collapsing duplicate parameter names", () => {
    expect(
      runTool(
        "query-string-builder",
        '[["q","blue sky"],["q","a+b"],["empty",""]]',
        "encode",
      ),
    ).toBe("q=blue+sky&q=a%2Bb&empty=");
    expect(() =>
      runTool("query-string-builder", '[["q",2]]', "encode"),
    ).toThrow("two strings");
  });
  it("parses only query text, preserving duplicates, names and empty values", () => {
    const parsed = runTool(
      "query-string-parser",
      "https://example.com/?q=blue+sky&q=a%2Bb&flag&=x#section",
      "encode",
    );
    expect(JSON.parse(parsed)).toEqual([
      ["q", "blue sky"],
      ["q", "a+b"],
      ["flag", ""],
      ["", "x"],
    ]);
    expect(() => runTool("query-string-parser", "q=%ZZ", "encode")).toThrow(
      "invalid percent escape",
    );
  });
  it("handles Unicode escapes without losing astral code points or surrogate pairs", () => {
    expect(runTool("unicode-converter", "A🐈", "encode")).toBe(
      "\\u0041\\u{1f408}",
    );
    expect(
      runTool("unicode-converter", "\\u0041\\ud83d\\udc08\\u{1f408}", "decode"),
    ).toBe("A🐈🐈");
    expect(() => runTool("unicode-converter", "\\u{110000}", "decode")).toThrow(
      "valid Unicode",
    );
    expect(() => runTool("unicode-converter", "\\u04", "decode")).toThrow(
      "valid Unicode",
    );
  });
  it("rejects input above the workbench limit", () => {
    expect(() =>
      runTool("hex-encoder", "a".repeat(MAX_INPUT + 1), "encode"),
    ).toThrow("128 Ki characters");
  });
  it("accepts common hex dump styles and queries on addresses without a scheme", () => {
    for (const text of ["0x48, 0x69", "\\x48\\x69", "48:69", "4869"])
      expect(runTool("hex-decoder", text, "encode")).toBe("Hi");
    expect(
      JSON.parse(runTool("query-string-parser", "example.com/a?q=1#x", "encode")),
    ).toEqual([["q", "1"]]);
    expect(
      JSON.parse(runTool("query-string-parser", "?next=/a?b=c", "encode")),
    ).toEqual([["next", "/a?b=c"]]);
  });
});
