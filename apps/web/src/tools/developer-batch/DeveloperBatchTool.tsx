import { TextField } from '../../components/text-workspace/TextField'
import '../utility-workbench.css';
import { useDeferredValue, useEffect, useId, useRef, useState } from "react";
import { Copy, Download, FileUp } from "lucide-react";
import { MAX_INPUT, runTool, toolIds } from "./core";
import type { Direction, ToolId } from "./core";
import manifest from "./tools.json";
import "./developer-batch.css";

type Props = { toolId: string; files?: File[] };
const examples: Record<ToolId, [string, string?]> = {
  "ascii-converter": ["Hello!", "72 101 108 108 111 33"],
  "ascii-table": ["LF"],
  "hex-encoder": ["Hello, café!"],
  "hex-decoder": ["48 65 6c 6c 6f 2c 20 63 61 66 c3 a9 21"],
  "html-entities": ["Coffee & cake ©", "Coffee &amp; cake &#169;"],
  "query-string-builder": [
    '[["q", "blue sky"], ["tag", "goa"], ["tag", "design"]]',
  ],
  "query-string-parser": ["https://example.com/?q=blue+sky&tag=goa&tag=design"],
  "unicode-converter": ["A 🐈", "\\u0041\\u0020\\u{1f408}"],
};
const directions = new Set<ToolId>([
  "ascii-converter",
  "html-entities",
  "unicode-converter",
]);

export default function DeveloperBatchTool({ toolId, files }: Props) {
  const id = toolIds.find((tool) => tool === toolId);
  return id ? <DeveloperWorkbench key={id} id={id} file={files?.[0]} /> : null;
}

function DeveloperWorkbench({ id, file }: { id: ToolId; file?: File }) {
  const uid = useId();
  const [source, setSource] = useState("");
  const [direction, setDirection] = useState<Direction>("encode");
  const [fileError, setFileError] = useState("");
  const [notice, setNotice] = useState("");
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const operation = useRef(0);
  const deferred = useDeferredValue(source);
  const asciiTable = id === "ascii-table";
  const stale = source !== deferred || reading;
  const formats = manifest.find((tool) => tool.id === id)?.formats ?? [];
  let result = "";
  let error = "";
  if (deferred !== "" || asciiTable) {
    try {
      result = runTool(id, deferred, direction);
    } catch (cause) {
      error =
        cause instanceof Error
          ? cause.message
          : "Could not convert this input.";
    }
  }

  async function readFile(incoming: File) {
    const token = ++operation.current;
    setFileError("");
    setNotice("");
    setReading(true);
    try {
      if (incoming.size > MAX_INPUT)
        throw new Error("The file exceeds 128 KiB.");
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(
          await incoming.arrayBuffer(),
        );
      } catch {
        throw new Error("The file is not valid UTF-8 text.");
      }
      if (operation.current === token) setSource(text);
    } catch (cause) {
      if (operation.current === token)
        setFileError(
          cause instanceof Error ? cause.message : "Could not read the file.",
        );
    } finally {
      if (operation.current === token) setReading(false);
    }
  }

  useEffect(() => {
    if (file && !asciiTable) void readFile(file);
    return () => {
      operation.current++;
    };
  }, [file, asciiTable]);

  function edit(value: string) {
    operation.current++;
    setReading(false);
    setNotice("");
    if (value.length > MAX_INPUT) {
      setFileError("Input exceeds 128 Ki characters.");
      return;
    }
    setFileError("");
    setSource(value);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(result);
      setNotice("Copied.");
    } catch {
      setNotice(
        "Clipboard unavailable. You can select the output or download it.",
      );
    }
  }
  function download() {
    const extension =
      id === "query-string-parser" ? "json" : asciiTable ? "tsv" : "txt";
    const url = URL.createObjectURL(
      new Blob([result], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "paperclip-" + id + "." + extension;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const unavailable = stale || !!error || !!fileError || result.length === 0;
  const help =
    id === "query-string-builder"
      ? "Enter a JSON array of [name, value] string pairs. Repeated names keep their order."
      : id === "query-string-parser"
        ? "Paste a query string or an HTTP(S) URL. Nothing is opened or fetched."
        : id === "html-entities"
          ? "Decode semicolon-terminated numeric and common named entities. Unrecognized names stay unchanged."
          : id === "hex-decoder"
            ? "Paste hexadecimal byte pairs, with or without spaces. Bytes must form valid UTF-8."
            : id === "unicode-converter"
              ? "Supports JavaScript-style four-digit and braced Unicode escapes."
              : undefined;

  return (
    <section className="developer-batch utility-wb" aria-label="Developer workbench">
      <div className="developer-batch-actions wb-actions">
        {directions.has(id) && (
          <label>
            Direction{" "}
            <select
              value={direction}
              onChange={(event) => {
                setDirection(
                  event.currentTarget.value === "decode" ? "decode" : "encode",
                );
                setNotice("");
              }}
            >
              <option value="encode">Encode</option>
              <option value="decode">Decode</option>
            </select>
          </label>
        )}
        <button
          className="button"
          type="button"
          onClick={() =>
            edit(
              examples[id][direction === "decode" ? 1 : 0] ?? examples[id][0],
            )
          }
        >
          Use example
        </button>
        {formats.length > 0 && (
          <>
            <button
              className="button"
              type="button"
              onClick={() => fileInput.current?.click()}
            >
              <FileUp size={15} aria-hidden /> Open text file
            </button>
            <input
              type="file"
              hidden
              ref={fileInput}
              accept={formats.map((ext) => "." + ext).join(",")}
              onChange={(event) => {
                const incoming = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (incoming) void readFile(incoming);
              }}
            />
          </>
        )}
      </div>
      <div className="wb-split">
      <div className="wb-panel">
      <div className="wb-heading">
      <label htmlFor={uid + "-input"}>
        {asciiTable ? "Find a code or character" : "Input"}
      </label>
      <span className="wb-kicker">Source</span>
      </div>
      {asciiTable ? (
        <input
          id={uid + "-input"}
          type="search"
          placeholder="e.g. 0x41 or LF"
          value={source}
          onChange={(event) => edit(event.currentTarget.value)}
        />
      ) : (
        <TextField workspaceName="Input" format={id === 'query-string-builder' ? 'json' : 'text'}
          id={uid + "-input"}
          spellCheck={false}
          value={source}
          onValueChange={edit}
          aria-describedby={help ? uid + "-help" : undefined}
        />
      )}
      {help && <p id={uid + "-help"}>{help}</p>}
      {(fileError || (!stale && error)) && (
        <p className="developer-batch-error wb-alert" role="alert">
          {fileError || error}
        </p>
      )}
      </div>
      <div className="wb-panel">
      <div className="wb-heading"><label htmlFor={uid + "-output"}>Output</label><span className="wb-kicker">Local result</span></div>
      <TextField workspaceName="Output" format={id === 'query-string-parser' ? 'json' : 'text'}
        id={uid + "-output"}
        value={stale || error || fileError ? "" : result}
        readOnly
        spellCheck={false}
      />
      <div className="developer-batch-actions wb-actions">
        <button
          className="button"
          type="button"
          disabled={unavailable}
          onClick={() => void copy()}
        >
          <Copy size={15} aria-hidden /> Copy output
        </button>
        <button
          className="button"
          type="button"
          disabled={unavailable}
          onClick={download}
        >
          <Download size={15} aria-hidden /> Download
        </button>
        <span role="status">{reading ? "Reading file…" : notice}</span>
      </div>
      </div>
      </div>
    </section>
  );
}
