export const MAX_INPUT = 128 * 1024;
export const toolIds = [
  "ascii-converter",
  "ascii-table",
  "hex-encoder",
  "hex-decoder",
  "html-entities",
  "query-string-builder",
  "query-string-parser",
  "unicode-converter",
] as const;
export type ToolId = (typeof toolIds)[number];
export type Direction = "encode" | "decode";
type Pair = [string, string];

const controls =
  "NUL SOH STX ETX EOT ENQ ACK BEL BS HT LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US".split(
    " ",
  );
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  euro: "€",
  pound: "£",
};

function asciiTable(filter: string) {
  return (
    "Dec\tHex\tCharacter\n" +
    Array.from({ length: 128 }, (_, n) => {
      const label =
        n < 32
          ? controls[n]
          : n === 32
            ? "SPACE"
            : n === 127
              ? "DEL"
              : String.fromCharCode(n);
      return [String(n), "0x" + n.toString(16).padStart(2, "0"), label].join(
        "\t",
      );
    })
      .filter((row) => row.toLowerCase().includes(filter.trim().toLowerCase()))
      .join("\n")
  );
}

function asciiConvert(input: string, direction: Direction) {
  if (direction === "encode") {
    return Array.from(input, (char) => {
      const value = char.charCodeAt(0);
      if (value > 127)
        throw new Error(
          "ASCII accepts only characters 0–127. Use Unicode escapes for other text.",
        );
      return value;
    }).join(" ");
  }
  return input
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((token) => {
      if (!/^\d{1,3}$/.test(token) || Number(token) > 127)
        throw new Error("Enter decimal ASCII codes from 0 to 127.");
      return String.fromCharCode(Number(token));
    })
    .join("");
}

function textToHex(input: string) {
  return Array.from(new TextEncoder().encode(input), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join(" ");
}
function hexToText(input: string) {
  // Common dump styles: "0x48, 0x69", "\x48\x69" and "48:69".
  const hex = input.replace(/(^|[\s,:;])0x/gi, "$1").replace(/\\x/gi, "").replace(/[\s,:;]/g, "");
  if (/[^\da-f]/i.test(hex) || hex.length % 2)
    throw new Error("Enter pairs of hexadecimal digits, with optional spaces.");
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (pair) =>
    parseInt(pair, 16),
  );
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new Error("These bytes are not valid UTF-8 text.");
  }
}

function htmlEntities(input: string, direction: Direction) {
  if (direction === "encode") {
    const named: Record<string, string> = {
      "&": "amp",
      "<": "lt",
      ">": "gt",
      '"': "quot",
      "'": "apos",
    };
    return Array.from(input, (char) =>
      Object.hasOwn(named, char)
        ? "&" + named[char] + ";"
        : char.codePointAt(0)! > 126
          ? "&#" + char.codePointAt(0) + ";"
          : char,
    ).join("");
  }
  // Decode a single layer. Never use an HTML parser or render the output as markup.
  return input.replace(
    /&(#(?:[xX][\da-fA-F]+|\d+)|[a-zA-Z][a-zA-Z0-9]*);/g,
    (original, name: string) => {
      if (!name.startsWith("#"))
        return Object.hasOwn(entities, name) ? entities[name] : original;
      const hexadecimal = /^#[xX]/.test(name);
      const n = parseInt(
        name.slice(hexadecimal ? 2 : 1),
        hexadecimal ? 16 : 10,
      );
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : "\ufffd";
    },
  );
}

function queryPairs(input: string): Pair[] {
  // Only the given text is parsed; no URL is opened and no traffic is sent.
  let raw = input.trim();
  if (/^https?:\/\//i.test(raw)) {
    try {
      raw = new URL(raw).search;
    } catch {
      throw new Error("Enter a valid HTTP(S) URL or a query string.");
    }
  }
  // "example.com/page?q=1" and "/page?q=1" are addresses too; their path is not a parameter.
  const search = raw.replace(/^[^?#=&]*[/.][^?#=&]*\?/, "").replace(/^\?/, "").split("#", 1)[0];
  const decode = (value: string) => {
    try {
      return decodeURIComponent(value.replace(/\+/g, " "));
    } catch {
      throw new Error(
        "The query contains an invalid percent escape or invalid UTF-8.",
      );
    }
  };
  return search
    .split("&")
    .filter(Boolean)
    .map((part) => {
      const i = part.indexOf("=");
      return i < 0
        ? [decode(part), ""]
        : [decode(part.slice(0, i)), decode(part.slice(i + 1))];
    });
}

function buildQuery(input: string) {
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch {
    throw new Error("Enter a JSON list of [name, value] pairs.");
  }
  if (
    !Array.isArray(data) ||
    !data.every(
      (pair) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((item) => typeof item === "string"),
    )
  ) {
    throw new Error("Use exactly two strings in each [name, value] pair.");
  }
  return new URLSearchParams(data as Pair[]).toString();
}

function unicodeEscapes(input: string, direction: Direction) {
  if (direction === "encode")
    return Array.from(input, (char) => {
      const cp = char.codePointAt(0)!;
      return cp <= 0xffff
        ? "\\u" + cp.toString(16).padStart(4, "0")
        : "\\u{" + cp.toString(16) + "}";
    }).join("");
  return input.replace(
    /\\u(?:\{([\da-fA-F]{1,6})\}|([\da-fA-F]{4})|(?![\da-fA-F]{4}))/g,
    (_original, braced?: string, fixed?: string) => {
      if (fixed) return String.fromCharCode(parseInt(fixed, 16));
      const cp = braced ? parseInt(braced, 16) : -1;
      if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))
        throw new Error(
          "Enter valid Unicode escapes such as \\u0041 or \\u{1f431}.",
        );
      return String.fromCodePoint(cp);
    },
  );
}

export function runTool(id: ToolId, source: string, direction: Direction) {
  if (source.length > MAX_INPUT)
    throw new Error("Input exceeds 128 Ki characters.");
  switch (id) {
    case "ascii-table":
      return asciiTable(source);
    case "ascii-converter":
      return asciiConvert(source, direction);
    case "hex-encoder":
      return textToHex(source);
    case "hex-decoder":
      return hexToText(source);
    case "html-entities":
      return htmlEntities(source, direction);
    case "query-string-parser":
      return JSON.stringify(queryPairs(source), null, 2);
    case "query-string-builder":
      return buildQuery(source);
    case "unicode-converter":
      return unicodeEscapes(source, direction);
  }
}
